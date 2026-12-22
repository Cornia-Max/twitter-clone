"""QLoRA fine-tuning of Llama 3.1 8B: 4-bit weights from bitsandbytes, adapters from PEFT."""
import torch
from datasets import load_dataset
from peft import LoraConfig, prepare_model_for_kbit_training
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig
from trl import SFTConfig, SFTTrainer

model_id = "unsloth/Meta-Llama-3.1-8B-Instruct"

bnb_config = BitsAndBytesConfig(
    load_in_4bit=True,
    bnb_4bit_quant_type="nf4",
    bnb_4bit_use_double_quant=True,
    bnb_4bit_compute_dtype=torch.bfloat16,
)
model = AutoModelForCausalLM.from_pretrained(
    model_id,
    quantization_config=bnb_config,
    device_map="auto",
)
model = prepare_model_for_kbit_training(model)
tokenizer = AutoTokenizer.from_pretrained(model_id)
print(f"Memory footprint: {model.get_memory_footprint() / 1e9:.2f} GB")

trainer = SFTTrainer(
    model=model,
    processing_class=tokenizer,
    args=SFTConfig(
        output_dir="llama-3.1-8b-qlora",
        per_device_train_batch_size=1,
        gradient_accumulation_steps=4,
        max_steps=5,
        learning_rate=2e-4,
        logging_steps=1,
        optim="paged_adamw_8bit",
        max_length=512,
        bf16=True,
        report_to="none",
    ),
    train_dataset=load_dataset("trl-lib/Capybara", split="train[:32]"),
    peft_config=LoraConfig(
        r=16,
        lora_alpha=32,
        lora_dropout=0.05,
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj"],
        task_type="CAUSAL_LM",
    ),
)
trainer.train()
trainer.save_model()
print(f"Peak memory: {torch.cuda.max_memory_allocated() / 1e9:.2f} GB")
