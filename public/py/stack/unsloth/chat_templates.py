"""Chat formats and the masking of everything but the answers."""

CHATML = ("{% for message in messages %}{{'<|im_start|>' + message['role'] + '\\n' + message['content'] + '<|im_end|>\\n'}}"
          "{% endfor %}{% if add_generation_prompt %}{{ '<|im_start|>assistant\\n' }}{% endif %}")
LLAMA3 = ("{{ bos_token }}{% for message in messages %}{{'<|start_header_id|>' + message['role'] + '<|end_header_id|>\\n\\n' + "
          "message['content'] | trim + '<|eot_id|>'}}{% endfor %}{% if add_generation_prompt %}"
          "{{ '<|start_header_id|>assistant<|end_header_id|>\\n\\n' }}{% endif %}")
ALPACA = ("{% if messages[0]['role'] == 'system' %}{{ messages[0]['content'] + '\\n\\n' }}{% set messages = messages[1:] %}{% else %}"
          "{{ 'Below are some instructions that describe some tasks. Write responses that appropriately complete each request.\\n\\n' }}"
          "{% endif %}{% for message in messages %}{% if message['role'] == 'user' %}{{ '### Instruction:\\n' + message['content'] + "
          "'\\n\\n' }}{% else %}{{ '### Response:\\n' + message['content'] + eos_token + '\\n\\n' }}{% endif %}{% endfor %}"
          "{% if add_generation_prompt %}{{ '### Response:\\n' }}{% endif %}")
MISTRAL = ("{{ bos_token }}{% for message in messages %}{% if message['role'] == 'user' %}{{ '[INST] ' + message['content'] + "
           "' [/INST]' }}{% else %}{{ message['content'] + eos_token }}{% endif %}{% endfor %}")
GEMMA = ("{{ bos_token }}{% for message in messages %}{{ '<start_of_turn>' + ('model' if message['role'] == 'assistant' else "
         "message['role']) + '\\n' + message['content'] | trim + '<end_of_turn>\\n' }}{% endfor %}{% if add_generation_prompt %}"
         "{{ '<start_of_turn>model\\n' }}{% endif %}")
#: name -> (template, end of a turn)
CHAT_TEMPLATES = {'chatml': (CHATML, '<|im_end|>'), 'qwen-2.5': (CHATML, '<|im_end|>'), 'qwen2.5': (CHATML, '<|im_end|>'),
                  'llama-3': (LLAMA3, '<|eot_id|>'), 'llama-3.1': (LLAMA3, '<|eot_id|>'), 'llama-3.2': (LLAMA3, '<|eot_id|>'),
                  'llama-3.3': (LLAMA3, '<|eot_id|>'), 'alpaca': (ALPACA, None), 'mistral': (MISTRAL, None),
                  'gemma': (GEMMA, '<end_of_turn>'), 'gemma-2': (GEMMA, '<end_of_turn>')}


def get_chat_template(tokenizer, chat_template='chatml', mapping=None, map_eos_token=True, system_message=None):
    if isinstance(chat_template, tuple):
        template, end = chat_template
    elif chat_template in CHAT_TEMPLATES:
        template, end = CHAT_TEMPLATES[chat_template]
    else:
        raise ValueError(f'Unsloth: `{chat_template}` is not a known template. Available: {sorted(CHAT_TEMPLATES)}')
    if mapping and mapping != {'role': 'role', 'content': 'content', 'user': 'user', 'assistant': 'assistant'}:
        role, content = mapping.get('role', 'role'), mapping.get('content', 'content')
        template = template.replace("['role']", f"['{role}']").replace("['content']", f"['{content}']")
        for name in ('user', 'assistant'):
            template = template.replace(f"'{name}'", f"'{mapping.get(name, name)}'")
    known = tokenizer.convert_tokens_to_ids(end) if end else None
    if end and map_eos_token and known is not None and known != tokenizer.unk_token_id:
        tokenizer.eos_token = end
    tokenizer.chat_template = template
    return tokenizer


def standardize_sharegpt(dataset, aliases_for_system=('system',), aliases_for_user=('user', 'human', 'input'),
                         aliases_for_assistant=('gpt', 'assistant', 'output'), **_):
    """{'from': 'human', 'value': ...} becomes {'role': 'user', 'content': ...}."""
    if 'conversations' not in dataset.column_names:
        return dataset
    roles = {a: role for role, names in (('system', aliases_for_system), ('user', aliases_for_user),
                                         ('assistant', aliases_for_assistant)) for a in names}

    def convert(rows):
        out = []
        for turns in rows['conversations']:
            keys = turns[0].keys() if turns else ()
            who, what = ('from', 'value') if 'from' in keys else ('role', 'content')
            out.append([{'role': roles.get(turn[who], turn[who]), 'content': turn[what]} for turn in turns])
        return {'conversations': out}
    return dataset.map(convert, batched=True, desc='Unsloth: Standardizing formats')


standardize_data_formats = standardize_sharegpt


def _places(ids, part):
    return [i for i in range(len(ids) - len(part) + 1) if ids[i:i + len(part)] == part]


def train_on_responses_only(trainer, instruction_part=None, response_part=None, force_match=True, tokenizer=None,
                            num_proc=None, **_):
    tokenizer = tokenizer or getattr(trainer, 'processing_class', None) or trainer.tokenizer
    asks, answers = (tokenizer(part, add_special_tokens=False)['input_ids'] for part in (instruction_part, response_part))

    def mask(rows):
        labels = []
        for ids in rows['input_ids']:
            row, starts, ends = [-100] * len(ids), _places(ids, answers), _places(ids, asks)
            for start in starts:
                begin = start + len(answers)
                end = next((e for e in ends if e >= begin), len(ids))
                row[begin:end] = ids[begin:end]
            labels.append(row)
        return {'labels': labels}
    for name in ('train_dataset', 'eval_dataset'):
        data = getattr(trainer, name, None)
        if data is None:
            continue
        data = data.map(mask, batched=True, num_proc=num_proc)
        kept = data.filter(lambda row: any(label != -100 for label in row['labels']))
        if len(kept) == 0:
            raise ZeroDivisionError('Unsloth: All labels in your dataset are -100. Training losses will be all 0. Are you sure you '
                                    'used `train_on_responses_only` correctly?')
        setattr(trainer, name, kept)
    return trainer
