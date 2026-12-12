"""Fine-tune FunctionGemma 270M (LoRA) on the ANC form, on a laptop CPU.

Input: bench/train/anc_train.jsonl (make_train_data.mjs) and bench/anc_tools.json (anc_tools.mjs),
so the prompt is exactly the one the bench tests with. Loss only on the model's answer.

Usage:
  python bench/finetune.py --base <dir of base model> --out <dir> [--epochs 2] [--limit N] [--probe]
  python bench/finetune.py --eval --model <dir> --outputs <file.json>   # answers for the English test items
  Tamil run: --data train/anc_train_ta.jsonl train/anc_train.jsonl --mix-en 600 --init-adapter <run1>/adapter
  Eval other items: --eval --only ta|mix|en|all  or  --items dialect_transcripts.json
"""
import argparse
import json
import math
import random
import time
from pathlib import Path

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

HERE = Path(__file__).parent
TOOLS = json.loads((HERE / "anc_tools.json").read_text(encoding="utf-8"))


def prompt_messages(section, text):
    return [
        {"role": "developer", "content": TOOLS["developer"]},
        {"role": "user", "content": TOOLS["user_prefix"].replace("{t}", text)},
    ]


def answer_message(section, expected):
    return {"role": "assistant", "tool_calls": [{"type": "function", "function": {"name": TOOLS["fn_name"][section], "arguments": expected}}]}


def encode(tok, row, max_len=768):
    tools = TOOLS["tools"][row["section"]]
    msgs = prompt_messages(row["section"], row["text"])
    prompt = tok.apply_chat_template(msgs, tools=tools, tokenize=False, add_generation_prompt=True)
    full = tok.apply_chat_template(msgs + [answer_message(row["section"], row["expected"])], tools=tools, tokenize=False)
    assert full.startswith(prompt), "chat template: answer does not extend the prompt"
    p_ids = tok(prompt, add_special_tokens=False)["input_ids"]
    f_ids = tok(full, add_special_tokens=False)["input_ids"][:max_len]
    labels = [-100] * len(p_ids) + f_ids[len(p_ids):]
    return torch.tensor([f_ids]), torch.tensor([labels[: len(f_ids)]])


def answer_loss(model, ids, labels):
    """Loss on the answer only, computing vocabulary scores just there (the prompt is ~90% of the
    tokens and the vocabulary has 262k words, so this is most of the work saved)."""
    inner = model.get_base_model()
    hidden = inner.model(input_ids=ids).last_hidden_state  # (1, T, H)
    pos = (labels[0, 1:] != -100).nonzero().squeeze(-1)  # targets t+1 predicted at t
    logits = inner.lm_head(hidden[0, pos])
    return torch.nn.functional.cross_entropy(logits.float(), labels[0, pos + 1])


def train(args):
    torch.manual_seed(0)
    random.seed(0)
    torch.set_num_threads(args.threads)
    from peft import LoraConfig, get_peft_model

    tok = AutoTokenizer.from_pretrained(args.base)
    model = AutoModelForCausalLM.from_pretrained(args.base, dtype=torch.float32, attn_implementation="eager")
    if args.init_adapter:  # continue from an earlier LoRA (e.g. run 1, English)
        from peft import PeftModel

        model = PeftModel.from_pretrained(model, args.init_adapter, is_trainable=True)
    else:
      model = get_peft_model(model, LoraConfig(r=16, lora_alpha=32, lora_dropout=0.05, target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"], task_type="CAUSAL_LM"))
    model.print_trainable_parameters()

    rows = []
    for f in args.data:
        part = [json.loads(l) for l in (HERE / f).read_text(encoding="utf-8").splitlines() if l.strip()]
        if args.mix_en and f.endswith("anc_train.jsonl"):  # English replay: a sample only
            random.Random(3).shuffle(part)
            part = part[: args.mix_en]
        print(f"{f}: {len(part)} rows", flush=True)
        rows += part
    random.shuffle(rows)
    if args.limit:
        rows = rows[: args.limit]
    held = rows[: max(1, len(rows) // 20)]
    rows = rows[len(held):]
    data = [encode(tok, r) for r in rows]
    held_data = [encode(tok, r) for r in held]
    lens = sorted(x[0].shape[1] for x in data)
    print(f"{len(data)} train, {len(held_data)} held out; tokens median {lens[len(lens) // 2]}, max {lens[-1]}", flush=True)

    opt = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=args.lr, weight_decay=0.0)
    steps = math.ceil(len(data) * args.epochs / args.accum)
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1.0, (s + 1) / 20) * max(0.05, 1 - s / steps))

    def held_loss():
        model.eval()
        with torch.no_grad():
            tot = sum(answer_loss(model, i, l).item() for i, l in held_data)
        model.train()
        return tot / len(held_data)

    out = Path(args.out)
    ckpt = out / "checkpoint"
    start = 0  # examples already done (resume)
    if (ckpt / "state.json").exists():
        from peft import set_peft_model_state_dict
        from safetensors.torch import load_file

        set_peft_model_state_dict(model, load_file(str(ckpt / "adapter_model.safetensors")))
        opt.load_state_dict(torch.load(ckpt / "optimizer.pt"))
        st = json.loads((ckpt / "state.json").read_text())
        start, step0 = st["done"], st["step"]
        for _ in range(step0):
            sched.step()
        print(f"resumed at example {start}, step {step0}", flush=True)
    else:
        print(f"held-out loss before: {held_loss():.4f}", flush=True)

    def save_ckpt(done, step):
        ckpt.mkdir(parents=True, exist_ok=True)
        model.save_pretrained(ckpt)
        torch.save(opt.state_dict(), ckpt / "optimizer.pt")
        (ckpt / "state.json").write_text(json.dumps({"done": done, "step": step}))

    model.train()
    t0 = time.time()
    step = start // args.accum
    first = step
    run = 0.0
    rng = random.Random(1)  # same order on every run, so a resume skips exactly what was done
    for ep in range(args.epochs):
        order = list(range(len(data)))
        rng.shuffle(order)
        for n, idx in enumerate(order):
            done = ep * len(data) + n
            if done < start:
                continue
            i, l = data[idx]
            loss = answer_loss(model, i, l) / args.accum
            loss.backward()
            run += loss.item()
            if (n + 1) % args.accum == 0 or n == len(order) - 1:
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                opt.step()
                sched.step()
                opt.zero_grad()
                step += 1
                if step % 10 == 0 or args.probe:
                    el = time.time() - t0
                    print(f"{time.strftime('%H:%M')} epoch {ep + 1} step {step}/{steps} loss {run / 10 if not args.probe else run:.4f} · {el / 60:.1f} min, ~{el / max(1, step - first) * (steps - step) / 60:.0f} min left", flush=True)
                    run = 0.0
                if step % 20 == 0 and not args.probe:
                    save_ckpt(done + 1, step)
                if args.probe and step >= 3:
                    return
        print(f"epoch {ep + 1} done · held-out loss {held_loss():.4f}", flush=True)

    model.save_pretrained(out / "adapter")
    merged = model.merge_and_unload()
    merged.save_pretrained(out / "merged", safe_serialization=True)
    tok.save_pretrained(out / "merged")
    print(f"saved to {out} · {(time.time() - t0) / 60:.1f} min", flush=True)


def evaluate(args):
    torch.set_num_threads(args.threads)
    tok = AutoTokenizer.from_pretrained(args.model)
    model = AutoModelForCausalLM.from_pretrained(args.model, dtype=torch.float32, attn_implementation="eager").eval()
    items = json.loads((HERE / (args.items or "anc_transcripts.json")).read_text(encoding="utf-8"))["items"]
    items = [x for x in items if args.items or args.only == "all" or x["lang"] == args.only][: args.limit or None]
    outs = {}
    times = []
    for it in items:
        tools = TOOLS["tools"][it["section"]]
        prompt = tok.apply_chat_template(prompt_messages(it["section"], it["transcript"]), tools=tools, tokenize=False, add_generation_prompt=True)
        ids = tok(prompt, add_special_tokens=False, return_tensors="pt")
        t = time.time()
        with torch.no_grad():
            g = model.generate(**ids, max_new_tokens=160, do_sample=False)
        times.append(time.time() - t)
        outs[it["id"]] = tok.decode(g[0][ids["input_ids"].shape[1]:], skip_special_tokens=False)
        print(it["id"], f"{times[-1]:.1f}s", outs[it["id"]][:160].replace("\n", " "), flush=True)
    Path(args.outputs).write_text(json.dumps(outs, ensure_ascii=False, indent=1), encoding="utf-8")
    times.sort()
    print(f"{len(items)} items · median {times[len(times) // 2]:.1f}s · wrote {args.outputs}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base")
    ap.add_argument("--out")
    ap.add_argument("--epochs", type=int, default=2)
    ap.add_argument("--lr", type=float, default=2e-4)
    ap.add_argument("--accum", type=int, default=8)
    ap.add_argument("--threads", type=int, default=4)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--probe", action="store_true")
    ap.add_argument("--eval", action="store_true")
    ap.add_argument("--model")
    ap.add_argument("--outputs")
    ap.add_argument("--data", nargs="+", default=["train/anc_train.jsonl"], help="training files under bench/")
    ap.add_argument("--mix-en", type=int, default=0, help="use only this many rows of train/anc_train.jsonl")
    ap.add_argument("--init-adapter", help="start from this LoRA adapter instead of a new one")
    ap.add_argument("--only", default="en", help="eval: en, ta, mix or all")
    ap.add_argument("--items", help="eval: another items file under bench/ (e.g. dialect_transcripts.json)")
    a = ap.parse_args()
    evaluate(a) if a.eval else train(a)
