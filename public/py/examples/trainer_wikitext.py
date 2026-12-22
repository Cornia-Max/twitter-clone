"""Causal language modeling with Trainer: DistilGPT-2 on WikiText-2, as in the Transformers documentation."""
import math

from datasets import load_dataset
from transformers import (
    AutoModelForCausalLM,
    AutoTokenizer,
    DataCollatorForLanguageModeling,
    Trainer,
    TrainingArguments,
)

checkpoint = "distilbert/distilgpt2"
wikitext = load_dataset("Salesforce/wikitext", "wikitext-2-raw-v1")
wikitext["train"] = wikitext["train"].select(range(400))
wikitext["validation"] = wikitext["validation"].select(range(100))
del wikitext["test"]

tokenizer = AutoTokenizer.from_pretrained(checkpoint)
tokenized = wikitext.map(lambda rows: tokenizer(rows["text"]), batched=True, remove_columns=["text"])

block_size = 32


def group_texts(examples):
    joined = {k: sum(examples[k], []) for k in examples}
    total = len(joined["input_ids"]) // block_size * block_size
    result = {k: [t[i : i + block_size] for i in range(0, total, block_size)] for k, t in joined.items()}
    result["labels"] = result["input_ids"].copy()
    return result


lm_dataset = tokenized.map(group_texts, batched=True)
tokenizer.pad_token = tokenizer.eos_token

trainer = Trainer(
    model=AutoModelForCausalLM.from_pretrained(checkpoint),
    args=TrainingArguments(
        output_dir="distilgpt2-wikitext",
        eval_strategy="steps",
        eval_steps=5,
        max_steps=10,
        logging_steps=1,
        learning_rate=5e-5,
        weight_decay=0.01,
        per_device_train_batch_size=2,
        save_strategy="no",
        report_to="none",
    ),
    train_dataset=lm_dataset["train"],
    eval_dataset=lm_dataset["validation"].select(range(16)),
    data_collator=DataCollatorForLanguageModeling(tokenizer=tokenizer, mlm=False),
)
trainer.train()
print(f"Perplexity: {math.exp(trainer.evaluate()['eval_loss']):.2f}")
