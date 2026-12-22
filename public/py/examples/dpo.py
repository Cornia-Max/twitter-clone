"""Direct Preference Optimization with TRL on a model small enough to be computed completely."""
from datasets import load_dataset
from transformers import AutoModelForCausalLM, AutoTokenizer
from trl import DPOConfig, DPOTrainer

model_id = "trl-internal-testing/tiny-Qwen2ForCausalLM-2.5"
model = AutoModelForCausalLM.from_pretrained(model_id)
tokenizer = AutoTokenizer.from_pretrained(model_id)
train_dataset = load_dataset("trl-lib/ultrafeedback_binarized", split="train[:32]")

training_args = DPOConfig(
    output_dir="tiny-Qwen2-DPO",
    per_device_train_batch_size=2,
    max_length=64,
    max_steps=10,
    logging_steps=2,
    learning_rate=1e-3,
    save_strategy="no",
    report_to="none",
)
trainer = DPOTrainer(
    model=model, args=training_args, processing_class=tokenizer, train_dataset=train_dataset
)
trainer.train()
