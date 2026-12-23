/** What a new Gradio Space starts with. The Hub offers such templates in the form for a new Space. */
export interface SpaceTemplate {
  id: 'blank' | 'chatbot' | 'text';
  name: string;
  files: (model: string, ownCode?: boolean) => { path: string; content: string }[];
}

const REQUIREMENTS = 'transformers\ntorch\n';

const chatbot = (model: string, trust: string): string => `import gradio as gr
from transformers import AutoModelForCausalLM, AutoTokenizer

MODEL = "${model}"

tokenizer = AutoTokenizer.from_pretrained(MODEL${trust})
model = AutoModelForCausalLM.from_pretrained(MODEL${trust})


def respond(message, history, max_tokens, temperature, top_p):
    if tokenizer.chat_template:
        messages = [{"role": m["role"], "content": m["content"]} for m in history]
        messages.append({"role": "user", "content": message})
        inputs = tokenizer.apply_chat_template(
            messages, add_generation_prompt=True, return_dict=True, return_tensors="pt"
        )
    else:
        # A base model has never seen a conversation: it continues the text.
        inputs = tokenizer(message, return_tensors="pt")
    ids = inputs["input_ids"]
    start = ids.shape[1]
    # A few tokens at a time, so that the answer appears while it is written.
    for _ in range(0, int(max_tokens), 8):
        ids = model.generate(
            ids, max_new_tokens=8, do_sample=True, temperature=temperature, top_p=top_p,
            pad_token_id=tokenizer.eos_token_id,
        )
        yield tokenizer.decode(ids[0, start:], skip_special_tokens=True)
        if ids[0, -1] == tokenizer.eos_token_id:
            break


demo = gr.ChatInterface(
    respond,
    title=MODEL.split("/")[-1],
    additional_inputs=[
        gr.Slider(minimum=8, maximum=512, value=64, step=8, label="Max new tokens"),
        gr.Slider(minimum=0.1, maximum=2.0, value=0.7, step=0.1, label="Temperature"),
        gr.Slider(minimum=0.1, maximum=1.0, value=0.95, step=0.05, label="Top-p"),
    ],
)

if __name__ == "__main__":
    demo.launch()
`;

const text = (model: string, trust: string): string => `import gradio as gr
from transformers import pipeline

MODEL = "${model}"

pipe = pipeline("text-generation", model=MODEL${trust})


def generate(prompt, max_new_tokens, temperature):
    out = pipe(prompt, max_new_tokens=int(max_new_tokens), do_sample=True, temperature=temperature)
    return out[0]["generated_text"]


demo = gr.Interface(
    fn=generate,
    inputs=[
        gr.Textbox(label="Prompt", lines=3),
        gr.Slider(minimum=8, maximum=256, value=48, step=8, label="Max new tokens"),
        gr.Slider(minimum=0.1, maximum=2.0, value=0.7, step=0.1, label="Temperature"),
    ],
    outputs=gr.Textbox(label="Output", lines=8),
    title=MODEL.split("/")[-1],
)

if __name__ == "__main__":
    demo.launch()
`;

const withModel =
  (app: (model: string, trust: string) => string): SpaceTemplate['files'] =>
  (model, ownCode) => [
    // The code of such a model comes with its repository, and nothing runs it unasked.
    { path: 'app.py', content: app(model, ownCode ? ', trust_remote_code=True' : '') },
    { path: 'requirements.txt', content: REQUIREMENTS }
  ];

export const SPACE_TEMPLATES: SpaceTemplate[] = [
  { id: 'blank', name: 'Blank', files: () => [] },
  { id: 'chatbot', name: 'Chatbot', files: withModel(chatbot) },
  { id: 'text', name: 'Text generation', files: withModel(text) }
];
