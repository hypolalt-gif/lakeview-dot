#!/usr/bin/env bash
# =============================================================================
# LKDOT Ollama Setup — Import GGUF model and start local API server
# =============================================================================
# Prerequisites:
#   1. Ollama installed (https://ollama.com)
#   2. The GGUF file (lkdot-ai.q4_k_m.gguf) downloaded from Colab
#   3. This script and the GGUF file in the same directory
#
# Usage:
#   chmod +x ollama_setup.sh
#   ./ollama_setup.sh
# =============================================================================

set -e

# --- Configuration -----------------------------------------------------------
MODEL_NAME="lkd-ai"
GGUF_FILE="./lkdot-ai.q4_k_m.gguf"
OLLAMA_PORT="11434"
MODFILE_NAME="Modelfile"

echo "============================================================================="
echo "LKDOT AI — Ollama Setup"
echo "============================================================================="
echo ""

# --- Check Ollama is installed -----------------------------------------------
if ! command -v ollama &> /dev/null; then
    echo "[ERROR] Ollama is not installed or not in PATH."
    echo "Install it from https://ollama.com then re-run this script."
    exit 1
fi

echo "[INFO] Ollama version: $(ollama --version)"

# --- Check GGUF file exists --------------------------------------------------
if [ ! -f "$GGUF_FILE" ]; then
    echo "[ERROR] GGUF file not found: $GGUF_FILE"
    echo "Place the exported GGUF model from Colab in this folder and re-run."
    exit 1
fi

echo "[INFO] Found GGUF model: $GGUF_FILE"

# --- Stop any existing Ollama server -----------------------------------------
echo "[INFO] Stopping any existing Ollama server..."
pkill -f "ollama serve" 2>/dev/null || true
sleep 2

# --- Start Ollama server on port 11434 ---------------------------------------
echo "[INFO] Starting Ollama server on port $OLLAMA_PORT..."
export OLLAMA_HOST="0.0.0.0:$OLLAMA_PORT"
ollama serve &
OLLAMA_PID=$!
sleep 5

# Verify server is up
if ! curl -s http://localhost:$OLLAMA_PORT/api/tags > /dev/null 2>&1; then
    echo "[ERROR] Ollama server failed to start on port $OLLAMA_PORT"
    kill $OLLAMA_PID 2>/dev/null || true
    exit 1
fi
echo "[INFO] Ollama server is running on port $OLLAMA_PORT (PID: $OLLAMA_PID)"

# --- Create Modelfile --------------------------------------------------------
echo "[INFO] Creating Modelfile..."
cat > "$MODFILE_NAME" <<EOF
FROM ./$GGUF_FILE

TEMPLATE """{{ if .System }}<|start_header_id|>system<|end_header_id|>

{{ .System }}<|eot_id|>{{ end }}{{ if .Prompt }}<|start_header_id|>user<|end_header_id|>

{{ .Prompt }}<|eot_id|>{{ end }}<|start_header_id|>assistant<|end_header_id|>

"""

SYSTEM """You are the LKDOT AI Dispatcher. Summarize support tickets in 1-2 sentences. Then assign a priority (Low, Normal, High, Urgent) based on the severity. Return JSON with summary, priority, and reason."""

PARAMETER temperature 0.2
PARAMETER num_predict 300
PARAMETER stop "<|eot_id|>"
PARAMETER stop "<|start_header_id|>"
EOF

echo "[INFO] Modelfile created."

# --- Create / import the model -----------------------------------------------
echo "[INFO] Creating Ollama model '$MODEL_NAME'..."
ollama rm "$MODEL_NAME" 2>/dev/null || true
ollama create "$MODEL_NAME" -f "$MODFILE_NAME"

echo ""
echo "============================================================================="
echo "SUCCESS: Model '$MODEL_NAME' is ready in Ollama."
echo "============================================================================="
echo ""
echo "Test it with:"
echo "  curl http://localhost:$OLLAMA_PORT/v1/chat/completions \\"
echo "    -H 'Content-Type: application/json' \\"
echo "    -d '{\"model\": \"$MODEL_NAME\", \"messages\": [{\"role\": \"user\", \"content\": \"Test ticket: system down\"}]}'"
echo ""
echo "The server is running at: http://localhost:$OLLAMA_PORT"
echo "Keep this terminal open (or run in background) while using the bot."
echo ""
echo "To stop the server later: pkill -f 'ollama serve'"
