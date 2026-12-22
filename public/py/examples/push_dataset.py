"""Your own JSONL becomes a dataset on your Hub account, and comes back from there."""
import json

from datasets import load_dataset
from huggingface_hub import whoami

rows = [
    {"question": f"What is {a} + {b}?", "answer": str(a + b)}
    for a in range(10)
    for b in range(10)
]
with open("sums.jsonl", "w") as file:
    for row in rows:
        file.write(json.dumps(row) + "\n")

dataset = load_dataset("json", data_files="sums.jsonl", split="train")
splits = dataset.train_test_split(test_size=0.2, seed=42)
splits = splits.map(lambda row: {"text": f"Q: {row['question']}\nA: {row['answer']}"})
print(splits)

repo_id = f"{whoami()['name']}/sums"
splits.push_to_hub(repo_id, private=True)

again = load_dataset(repo_id, split="test")
print(again)
print(again[0])
for row in load_dataset(repo_id, split="train", streaming=True).take(2):
    print(row["text"])
