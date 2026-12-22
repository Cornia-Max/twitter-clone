"""Text generation with a pipeline, with a chat template and with streaming."""
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer, TextStreamer, pipeline, set_seed

set_seed(42)
generator = pipeline("text-generation", model="distilbert/distilgpt2", device=0 if torch.cuda.is_available() else -1)
for answer in generator("Hello, I'm a language model,", max_new_tokens=20, num_return_sequences=2, do_sample=True):
    print(answer["generated_text"])

model_id = "HuggingFaceTB/SmolLM2-135M-Instruct"
tokenizer = AutoTokenizer.from_pretrained(model_id)
model = AutoModelForCausalLM.from_pretrained(model_id, dtype=torch.float32)
messages = [{"role": "user", "content": "What is the capital of France?"}]
inputs = tokenizer.apply_chat_template(
    messages, add_generation_prompt=True, return_tensors="pt", return_dict=True
)
model.generate(**inputs, max_new_tokens=16, do_sample=False, streamer=TextStreamer(tokenizer, skip_prompt=True))
