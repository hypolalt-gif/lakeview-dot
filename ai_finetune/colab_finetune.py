# LKDOT AI Fine-Tuning — Google Colab + Ollama Export
# ====================================================
# Copy this entire cell into a Google Colab notebook and run it.
# You will need:
#   - A GPU runtime (Runtime -> Change runtime type -> T4 GPU)
#   - Your Hugging Face token (for downloading the base model)
#   - train_data.jsonl uploaded to the Colab session

# %%capture
# Install Unsloth and dependencies
!pip install -q unsloth[standard]@git+https://github.com/unslothai/unsloth.git
!pip install -q transformers accelerate bitsandbytes xformers
!pip install -q llama-cpp-python

import os
import json
import torch
from unsloth import FastLanguageModel
from transformers import TrainingArguments, Trainer, DataCollatorForLanguageModeling
from datasets import Dataset

# ------------------------------------------------------------------
# 1. Configuration
# ------------------------------------------------------------------
BASE_MODEL = "unsloth/llama-3-8b-bnb-4bit"
DATASET_FILE = "train_data.jsonl"
OUTPUT_DIR = "./lkdot-ai-lora"
GGUF_OUTPUT = "./lkdot-ai-gguf"
MAX_SEQ_LENGTH = 2048
HF_TOKEN = os.getenv("HF_TOKEN", "")  # Set this in Colab secrets if needed

# ------------------------------------------------------------------
# 2. Mount Google Drive (optional) and load dataset
# ------------------------------------------------------------------
# Uncomment the next two lines if you want to save to Google Drive:
# from google.colab import drive
# drive.mount('/content/drive')

def load_jsonl(path):
    records = []
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                records.append(json.loads(line))
    return records

raw_data = load_jsonl(DATASET_FILE)
print(f"Loaded {len(raw_data)} training examples from {DATASET_FILE}")

# ------------------------------------------------------------------
# 3. Format dataset for Llama-3 chat template
# ------------------------------------------------------------------
def format_example(example):
    """Convert a JSONL record into a single chat-formatted string."""
    messages = example.get("messages", [])
    # Llama-3 chat template
    text = ""
    for msg in messages:
        role = msg.get("role", "user")
        content = msg.get("content", "")
        if role == "system":
            text += f"<|start_header_id|>system<|end_header_id|>\n\n{content}<|eot_id|>"
        elif role == "user":
            text += f"<|start_header_id|>user<|end_header_id|>\n\n{content}<|eot_id|>"
        elif role == "assistant":
            text += f"<|start_header_id|>assistant<|end_header_id|>\n\n{content}<|eot_id|>"
    # Add generation prompt for assistant turn at end
    text += "<|start_header_id|>assistant<|end_header_id|>\n\n"
    return {"text": text}

dataset = Dataset.from_list([format_example(ex) for ex in raw_data])
print(f"Formatted dataset with {len(dataset)} examples")

# ------------------------------------------------------------------
# 4. Load base model with Unsloth (4-bit quantized)
# ------------------------------------------------------------------
model, tokenizer = FastLanguageModel.from_pretrained(
    model_name=BASE_MODEL,
    max_seq_length=MAX_SEQ_LENGTH,
    dtype=None,          # None = auto-detect (Float16 for T4, BFloat16 for newer GPUs)
    load_in_4bit=True,   # 4-bit quantization to fit on Colab GPU
    token=HF_TOKEN if HF_TOKEN else None,
)

# ------------------------------------------------------------------
# 5. Apply LoRA adapters
# ------------------------------------------------------------------
model = FastLanguageModel.get_peft_model(
    model,
    r=16,                              # LoRA rank
    target_modules=[
        "q_proj", "k_proj", "v_proj", "o_proj",
        "gate_proj", "up_proj", "down_proj",
    ],
    lora_alpha=16,
    lora_dropout=0,
    bias="none",
    use_gradient_checkpointing="unsloth",  # Unsloth's optimized checkpointing
    random_state=3407,
    use_rslora=False,
    loftq_config=None,
)

# ------------------------------------------------------------------
# 6. Tokenize dataset
# ------------------------------------------------------------------
def tokenize(example):
    return tokenizer(
        example["text"],
        truncation=True,
        max_length=MAX_SEQ_LENGTH,
        padding="max_length",
    )

tokenized_dataset = dataset.map(tokenize, batched=True, remove_columns=["text"])

# ------------------------------------------------------------------
# 7. Training arguments
# ------------------------------------------------------------------
training_args = TrainingArguments(
    output_dir=OUTPUT_DIR,
    per_device_train_batch_size=2,
    gradient_accumulation_steps=4,
    warmup_steps=10,
    max_steps=100,              # Increase for real training (e.g., 500-1000)
    learning_rate=2e-4,
    fp16=not torch.cuda.is_bf16_supported(),
    bf16=torch.cuda.is_bf16_supported(),
    logging_steps=10,
    save_strategy="no",
    report_to="none",
    optim="adamw_8bit",
    seed=3407,
)

# ------------------------------------------------------------------
# 8. Train
# ------------------------------------------------------------------
trainer = Trainer(
    model=model,
    args=training_args,
    train_dataset=tokenized_dataset,
    data_collator=DataCollatorForLanguageModeling(tokenizer=tokenizer, mlm=False),
)

trainer.train()

# ------------------------------------------------------------------
# 9. Save LoRA adapters
# ------------------------------------------------------------------
model.save_pretrained(OUTPUT_DIR)
tokenizer.save_pretrained(OUTPUT_DIR)
print(f"LoRA adapters saved to {OUTPUT_DIR}")

# ------------------------------------------------------------------
# 10. Merge LoRA into base model and export to GGUF
# ------------------------------------------------------------------
# Unload and merge
merged_model = FastLanguageModel.for_inference(model)  # enables inference mode
# Merge adapters into base weights
model.save_pretrained_merged(OUTPUT_DIR, tokenizer, save_method="merged_16bit")
print(f"Merged model saved to {OUTPUT_DIR}")

# ------------------------------------------------------------------
# 11. Convert to GGUF using llama.cpp conversion
# ------------------------------------------------------------------
# Clone llama.cpp if not present
if not os.path.exists("/content/llama.cpp"):
    !git clone https://github.com/ggerganov/llama.cpp.git /content/llama.cpp

# Install llama.cpp Python package for conversion
!pip install -q -e /content/llama.cpp

# Convert merged model to GGUF (Q4_K_M quantization = good balance of size/quality)
os.makedirs(GGUF_OUTPUT, exist_ok=True)

# Use the llama.cpp conversion script
!python /content/llama.cpp/convert_hf_to_gguf.py {OUTPUT_DIR} \
    --outtype q4_k_m \
    --outfile {GGUF_OUTPUT}/lkdot-ai.q4_k_m.gguf

print(f"GGUF model saved to {GGUF_OUTPUT}/lkdot-ai.q4_k_m.gguf")

# ------------------------------------------------------------------
# 12. Optional: Upload to Hugging Face
# ------------------------------------------------------------------
# from huggingface_hub import HfApi
# api = HfApi()
# api.upload_file(
#     path_or_fileobj=f"{GGUF_OUTPUT}/lkdot-ai.q4_k_m.gguf",
#     path_in_repo="lkdot-ai.q4_k_m.gguf",
#     repo_id="your-username/lkdot-ai",
#     token=HF_TOKEN,
# )

print("Done! Download the .gguf file from the Colab file sidebar.")
