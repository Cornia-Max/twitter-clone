import functools
import time

import torch

TARGETS = ['q_proj', 'k_proj', 'v_proj', 'o_proj', 'gate_proj', 'up_proj', 'down_proj']


def _device_info(dtype):
    if not torch.cuda.is_available():
        raise NotImplementedError('Unsloth cannot find any torch accelerator? You need a GPU.')
    card = torch.cuda.get_device_properties(0)
    return (f'GPU: {card.name}. Num GPUs = {torch.cuda.device_count()}. Max memory: {card.total_memory / 2 ** 30:.3f} GB.\n'
            f'   Torch: {torch.__version__}. CUDA: {card.major}.{card.minor}. CUDA Toolkit: {torch.version.cuda}.')


class FastLanguageModel:
    @staticmethod
    def from_pretrained(model_name='unsloth/Llama-3.2-1B-Instruct', max_seq_length=2048, dtype=None, load_in_4bit=True,
                        load_in_8bit=False, load_in_16bit=False, full_finetuning=False, token=None, device_map='sequential',
                        rope_scaling=None, fix_tokenizer=True, trust_remote_code=False,
                        use_gradient_checkpointing='unsloth', resize_model_vocab=None, revision=None,
                        use_exact_model_name=False, fast_inference=False, **options):
        import transformers
        import unsloth
        from transformers import AutoConfig, AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig
        info = _device_info(dtype)
        dtype = dtype or (torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16)
        if isinstance(dtype, str):
            dtype = getattr(torch, dtype)
        config = AutoConfig.from_pretrained(model_name, token=token, trust_remote_code=trust_remote_code, revision=revision)
        adapter = None
        if load_in_8bit or full_finetuning:
            load_in_4bit = False
        print(f'==((====))==  Unsloth {unsloth.__version__}: Fast {config.model_type.capitalize()} patching. Transformers: '
              f'{transformers.__version__}.\n   \\\\   /|    {info}\nO^O/ \\_/ \\    Dtype = {str(dtype).partition(".")[2]}. '
              f'4bit = {load_in_4bit}. Max seq length = {max_seq_length:,}.\n"-____-"')
        quantized = getattr(config, 'quantization_config', None)
        if (load_in_4bit or load_in_8bit) and quantized is None:
            options['quantization_config'] = BitsAndBytesConfig(
                load_in_4bit=True, bnb_4bit_use_double_quant=True, bnb_4bit_quant_type='nf4', bnb_4bit_compute_dtype=dtype
            ) if load_in_4bit else BitsAndBytesConfig(load_in_8bit=True)
        name = 'dtype' if int(transformers.__version__.split('.')[0]) >= 5 or \
            tuple(map(int, transformers.__version__.split('.')[:2])) >= (4, 56) else 'torch_dtype'
        model = AutoModelForCausalLM.from_pretrained(model_name, token=token, device_map={'': 0}, revision=revision,
                                                     trust_remote_code=trust_remote_code, **{name: dtype}, **options)
        tokenizer = AutoTokenizer.from_pretrained(adapter or model_name, token=token, revision=revision, padding_side='right',
                                                  model_max_length=max_seq_length, trust_remote_code=trust_remote_code)
        if tokenizer.pad_token is None:
            tokenizer.pad_token = tokenizer.eos_token
        model.max_seq_length = max_seq_length
        return _with_saving(model), tokenizer

    @staticmethod
    def get_peft_model(model, r=16, target_modules=TARGETS, lora_alpha=16, lora_dropout=0.0, bias='none',
                       layers_to_transform=None, layers_pattern=None, use_gradient_checkpointing='unsloth', random_state=3407,
                       max_seq_length=2048, use_rslora=False, modules_to_save=None, init_lora_weights=True, loftq_config=None,
                       temporary_location=None, use_dora=False, finetune_vision_layers=None, finetune_language_layers=None,
                       finetune_attention_modules=None, finetune_mlp_modules=None, **options):
        import unsloth
        from peft import LoraConfig, PeftModelForCausalLM, get_peft_model, prepare_model_for_kbit_training
        from transformers import set_seed
        if isinstance(model, PeftModelForCausalLM):
            raise TypeError('Unsloth: Your model already has LoRA adapters. No need to run this again!')
        if not isinstance(r, int) or r <= 0:
            raise TypeError(f'Unsloth: Rank of {r} must be larger than 0.')
        if lora_dropout != 0:
            print(f'Unsloth: Dropout = 0 is supported for fast patching. You are using dropout = {lora_dropout}.\n'
                  'Unsloth will patch all other layers, except LoRA matrices, causing a performance hit.')
        set_seed(random_state)
        length = getattr(model, 'max_seq_length', max_seq_length)
        if getattr(model, 'is_loaded_in_4bit', False) or getattr(model, 'is_loaded_in_8bit', False):
            model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=bool(use_gradient_checkpointing))
        elif use_gradient_checkpointing:
            model.gradient_checkpointing_enable()
            model.enable_input_require_grads()
        config = LoraConfig(r=r, lora_alpha=lora_alpha, target_modules=target_modules, lora_dropout=lora_dropout, bias=bias,
                            task_type='CAUSAL_LM', layers_to_transform=layers_to_transform, layers_pattern=layers_pattern,
                            init_lora_weights=init_lora_weights, use_rslora=use_rslora, modules_to_save=modules_to_save,
                            use_dora=use_dora, **({'loftq_config': loftq_config} if loftq_config else {}), **options)
        layers = getattr(model.config.get_text_config(), 'num_hidden_layers', 0)
        model = get_peft_model(model, config)
        names = [] if isinstance(target_modules, str) else list(target_modules)
        attention, mlp = (sum(n in names for n in group) for group in (TARGETS[:3], TARGETS[4:]))
        print(f'Unsloth {unsloth.__version__} patched {layers} layers with {layers * (attention == 3)} QKV layers, '
              f'{layers * ("o_proj" in names)} O layers and {layers * (mlp == 3)} MLP layers.')
        model.max_seq_length = length
        return _with_saving(model)

    @staticmethod
    def for_inference(model):
        model.eval()
        model.config.use_cache = True
        return model

    @staticmethod
    def for_training(model, use_gradient_checkpointing=True):
        model.train()
        return model


FastModel = FastVisionModel = FastLanguageModel


def _merged(model, tokenizer, folder, save_method):
    """Folds the adapter into the weights and writes a model any program can load."""
    from peft import PeftModel
    if save_method not in ('merged_16bit', 'merged_4bit', 'merged_4bit_forced', 'lora'):
        raise RuntimeError("Unsloth: You can only use 'merged_16bit', 'merged_4bit' or 'lora' as save_method.")
    if save_method != 'lora' and isinstance(model, PeftModel):
        print('Unsloth: Merging 4bit and LoRA weights to 16bit...')
        model = model.merge_and_unload()
        if save_method == 'merged_16bit' and getattr(model, 'is_loaded_in_4bit', False):
            model = model.dequantize()
    started = time.time()
    model.save_pretrained(folder)
    if tokenizer is not None:
        tokenizer.save_pretrained(folder)
    print(f'Unsloth: Saving model... Done in {time.time() - started:.0f}s.')
    return model


def _with_saving(model):
    def save_pretrained_merged(save_directory, tokenizer=None, save_method='merged_16bit', push_to_hub=False, token=None, **_):
        merged = _merged(model, tokenizer, save_directory, save_method)
        if push_to_hub:
            merged.push_to_hub(save_directory, token=token)

    def push_to_hub_merged(repo_id, tokenizer=None, save_method='merged_16bit', token=None, private=None, **_):
        merged = _merged(model, tokenizer, repo_id.rpartition('/')[2], save_method)
        merged.push_to_hub(repo_id, token=token, private=private)
        if tokenizer is not None:
            tokenizer.push_to_hub(repo_id, token=token, private=private)

    def gguf(*_, **__):
        raise RuntimeError('[mirrorworld] GGUF files are made by llama.cpp, a compiled program that this Python cannot start. Use '
                           'save_pretrained_merged() and convert the folder on the machine.')
    model.save_pretrained_merged, model.push_to_hub_merged = save_pretrained_merged, push_to_hub_merged
    model.save_pretrained_gguf = model.push_to_hub_gguf = functools.wraps(gguf)(gguf)
    return model
