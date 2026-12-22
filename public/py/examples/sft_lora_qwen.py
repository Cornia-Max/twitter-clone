"""LoRA fine-tuning of Qwen2.5-7B-Instruct on Capybara, as in the TRL documentation."""
from datasets import load_dataset
from peft import LoraConfig
from trl import SFTConfig, SFTTrainer

dataset = load_dataset("trl-lib/Capybara", split="train[:64]")

peft_config = LoraConfig(
    r=16,
    lora_alpha=32,
    lora_dropout=0.05,
    target_modules="all-linear",
    task_type="CAUSAL_LM",
)

training_args = SFTConfig(
    output_dir="Qwen2.5-7B-Capybara-LoRA",
    per_device_train_batch_size=2,
    gradient_accumulation_steps=2,
    learning_rate=2e-4,
    max_steps=8,
    logging_steps=1,
    save_steps=4,
    bf16=True,
    max_length=1024,
    report_to="none",
)

trainer = SFTTrainer(
    model="Qwen/Qwen2.5-7B-Instruct",
    args=training_args,
    train_dataset=dataset,
    peft_config=peft_config,
)
trainer.model.print_trainable_parameters()
trainer.train()
trainer.save_model()
