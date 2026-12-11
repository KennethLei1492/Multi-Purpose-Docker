"""The AI models chat page: http://localhost:7860 (started by `mpd-ai`, opened by the start button).

Tabs:
  Chat          prompt normally; pick a mode (plain chat, engineering solver, ask my documents, all six models,
                multi-part planning), a Claude model and an effort; attach files with the paperclip.
  Build         the build-project skill: builds or improves a project in the workspace folder.
  Check         the deterministic answer checker (no model call).
  Local model   the small numpy transformer behind the 20 language-model concepts.
  About         sign-in status and versions.
"""
from __future__ import annotations

import os

import gradio as gr

import backend as B

TITLE = "Advanced AI Technique Models"


def _status_md() -> str:
    return B.plan_status(refresh=True).message


def chat_fn(message, history, mode, model, effort):
    if isinstance(message, dict):  # multimodal textbox: {"text": ..., "files": [...]}
        text, files = message.get("text", ""), message.get("files") or []
    else:
        text, files = message, []
    paths = [f if isinstance(f, str) else (f.get("path") if isinstance(f, dict) else getattr(f, "path", None)) for f in files]
    return B.answer(text, history, mode, model, effort, [p for p in paths if p])


def build_ui() -> gr.Blocks:
    with gr.Blocks(title=TITLE, fill_height=True) as demo:
        gr.Markdown(f"## {TITLE}")
        status = gr.Markdown(_status_md())
        with gr.Tabs():
            with gr.Tab("Chat"):
                with gr.Row():
                    mode = gr.Dropdown(list(B.MODES), value="Chat", label="Mode", scale=2)
                    model = gr.Dropdown(B.MODEL_CHOICES, value=os.environ.get("PIPELINE_MODEL", "opus"), label="Claude model", allow_custom_value=True, scale=1)
                    effort = gr.Dropdown(B.EFFORTS, value=os.environ.get("PIPELINE_EFFORT", "high"), label="Effort", scale=1)
                mode_help = gr.Markdown(B.MODES["Chat"])
                mode.change(lambda m: B.MODES.get(m, ""), inputs=mode, outputs=mode_help)
                gr.ChatInterface(
                    chat_fn,
                    multimodal=True,
                    additional_inputs=[mode, model, effort],
                    textbox=gr.MultimodalTextbox(placeholder="Ask anything. Attach files with the paperclip.", file_count="multiple"),
                    fill_height=True,
                    save_history=True,
                )
            with gr.Tab("Build a project"):
                gr.Markdown(
                    "Builds a new project, or improves an existing one, in a folder of your `workspace`. Claude Code runs the "
                    "`build-project` skill with its planner, implementer and verifier, inside this container only."
                )
                b_prompt = gr.Textbox(lines=4, label="What should it build or improve?", placeholder="e.g. a Python CLI that sizes a steel shaft from torque, speed and safety factor, with tests")
                with gr.Row():
                    b_folder = gr.Textbox(value="my-project", label="Folder in workspace")
                    b_model = gr.Dropdown(B.MODEL_CHOICES, value=os.environ.get("PIPELINE_MODEL", "opus"), label="Claude model", allow_custom_value=True)
                    b_effort = gr.Dropdown(B.EFFORTS, value="high", label="Effort")
                b_go = gr.Button("Build", variant="primary")
                b_out = gr.Markdown()
                b_go.click(B.build_project, inputs=[b_prompt, b_folder, b_model, b_effort], outputs=b_out)
            with gr.Tab("Check an answer"):
                gr.Markdown("Deterministic checks of a worked answer: arithmetic with units, consistency, plausibility, code syntax. No model call.")
                c_task = gr.Textbox(lines=2, label="Task (optional)")
                c_answer = gr.Textbox(lines=10, label="Worked answer")
                c_files = gr.File(file_count="multiple", label="Source documents to check quoted numbers against (optional)")
                c_go = gr.Button("Check", variant="primary")
                c_out = gr.Markdown()
                c_go.click(B.check_answer, inputs=[c_task, c_answer, c_files], outputs=c_out)
            with gr.Tab("Local language model"):
                gr.Markdown(
                    "The repository's own small transformer (tokenizer, embeddings, positional encoding, multi-head causal "
                    "attention, FFN, residuals, layer norm, KV cache), sampled with temperature, top-k and top-p. Offline."
                )
                l_prompt = gr.Textbox(value="The pump casing", label="Prompt")
                with gr.Row():
                    l_len = gr.Slider(1, 200, value=40, step=1, label="New tokens")
                    l_temp = gr.Slider(0.0, 2.0, value=0.8, step=0.05, label="Temperature (0 = greedy)")
                    l_k = gr.Slider(0, 200, value=50, step=1, label="Top-k (0 = off)")
                    l_p = gr.Slider(0.05, 1.0, value=0.9, step=0.05, label="Top-p (1 = off)")
                    l_seed = gr.Number(value=0, precision=0, label="Seed")
                l_go = gr.Button("Generate", variant="primary")
                l_out = gr.Markdown()
                l_go.click(B.local_generate, inputs=[l_prompt, l_len, l_temp, l_k, l_p, l_seed], outputs=l_out)
            with gr.Tab("About"):
                refresh = gr.Button("Check sign-in again")
                about = gr.Markdown(B.environment_report())
                refresh.click(lambda: (_status_md(), B.environment_report()), outputs=[status, about])
    return demo


if __name__ == "__main__":
    build_ui().queue(default_concurrency_limit=2).launch(
        server_name=os.environ.get("AI_UI_HOST", "0.0.0.0"),
        server_port=int(os.environ.get("AI_UI_PORT", "7860")),
        show_error=True,
        footer_links=[],
    )
