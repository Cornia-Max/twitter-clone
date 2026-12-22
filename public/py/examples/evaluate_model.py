"""The LM Evaluation Harness on a small model: a few questions of one task, really answered."""
import lm_eval
from lm_eval.utils import make_table

results = lm_eval.simple_evaluate(
    model="hf",
    model_args="pretrained=HuggingFaceTB/SmolLM2-135M-Instruct,dtype=float32",
    tasks=["arc_easy"],
    num_fewshot=0,
    limit=4,
    batch_size=1,
    bootstrap_iters=0,
)
print(make_table(results))
