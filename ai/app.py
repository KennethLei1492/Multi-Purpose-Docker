"""The AI models chat page: http://localhost:7860 (started by `mpd-ai`, opened by the start button).

Tabs:
  Chat          prompt normally; pick a mode, a Claude model and an effort; attach files with the paperclip.
  Build         the build-project skill: builds or improves a project in a workspace folder.
  Check         the deterministic answer checker (no model call).
  Local model   the small numpy transformer behind the 20 language-model concepts.
  About         sign-in status, what is inside, and how billing and privacy work.

All logic lives in backend.py; this file is layout and presentation only.
"""
from __future__ import annotations

import html
import os
from pathlib import Path

import gradio as gr

import backend as B

TITLE = "Advanced AI Technique Models"
TAGLINE = "Engineering-grade answers from Claude, checked by deterministic tools. Runs locally in Docker."
HERE = Path(__file__).resolve().parent
LOGO = HERE / "assets" / "logo.svg"

# Presentation metadata for each chat mode (the keys must match backend.MODES).
MODE_INFO = {
    "Chat": ("A normal conversation", "Questions, explanations, writing, quick help.", "Claude"),
    "Engineering solver": ("Draft, check, revise", "Calculations and design questions where the numbers must be right.", "Solver + deterministic gate"),
    "Ask my documents": ("Answers from your files", "Specs, datasheets, reports: cited answers, or a clear 'not in the documents'.", "Pipeline RAG + hybrid retrieval"),
    "Auto (all six models)": ("Let the pipeline route it", "Mixed requests: simple ones go to retrieval, multi-part ones are decomposed; every answer is verified and cached.", "All six pipeline models"),
    "Plan a multi-part task": ("Break it down", "Projects and reviews with several deliverables.", "Task decomposition"),
}
assert set(MODE_INFO) == set(B.MODES), "MODE_INFO must cover backend.MODES"

EXAMPLES = [
    ("Engineering solver", "Size a solid steel shaft for 400 N·m at 1500 rpm with a factor of safety of 2 against a 250 MPa yield strength."),
    ("Chat", "Explain the difference between BM25 and dense retrieval in three short paragraphs."),
    ("Plan a multi-part task", "Review a pump station design: check the hydraulic sizing, verify the motor rating at the duty point, and list open risks."),
    ("Engineering solver", "A 12 V DC motor draws 2.5 A at full load. Find the input power and the current at half load."),
]

CONCEPTS = [
    "tokenization", "token embedding", "positional encoding", "query / key / value", "scaled dot product",
    "causal mask", "multi-head attention", "feed-forward network", "residual connection", "layer normalization",
    "softmax", "next-token prediction", "cross-entropy loss", "perplexity", "gradient descent", "weight decay",
    "temperature sampling", "top-k sampling", "top-p sampling", "KV cache",
]

WELCOME = """
<div class="welcome">
  <h3>What can I help with?</h3>
  <p>Choose a <b>mode</b>, then type below or start from an example. Attach specs, datasheets or code with the paperclip.</p>
  <p class="muted">Every answer runs on your Claude Max plan through Claude Code. Nothing is billed per token.</p>
</div>
"""

CSS = """
.gradio-container { width: 100% !important; max-width: 1280px !important; margin: 0 auto !important; }
footer { display: none !important; }

/* header */
#app-header { padding: 0 !important; border: none !important; background: transparent !important; }
.hdr { display: flex; align-items: center; justify-content: space-between; gap: 18px; flex-wrap: wrap;
       padding: 18px 22px; border-radius: 16px; color: #fff;
       background: linear-gradient(120deg, #312e81 0%, #4338ca 45%, #0369a1 100%);
       box-shadow: 0 6px 24px rgba(30, 27, 75, .18); }
.hdr-brand { display: flex; align-items: center; gap: 14px; min-width: 0; }
.hdr-brand img { width: 42px; height: 42px; border-radius: 11px; box-shadow: 0 0 0 2px rgba(255,255,255,.25); }
.hdr h1 { margin: 0; font-size: 1.3rem; font-weight: 700; letter-spacing: -.01em; color: #fff; }
.hdr p { margin: 3px 0 0; font-size: .9rem; color: rgba(255,255,255,.82); }
.pill { display: inline-flex; align-items: center; gap: 9px; padding: 7px 14px; border-radius: 999px;
        font-size: .85rem; font-weight: 600; white-space: nowrap; color: #fff;
        background: rgba(255,255,255,.14); border: 1px solid rgba(255,255,255,.22); }
.dot { width: 9px; height: 9px; border-radius: 50%; background: #4ade80; box-shadow: 0 0 0 3px rgba(74,222,128,.28); }
.dot.warn { background: #fbbf24; box-shadow: 0 0 0 3px rgba(251,191,36,.3); }
.status-note { margin: 10px 2px 0; padding: 10px 14px; border-radius: 10px; font-size: .9rem;
               background: rgba(251,191,36,.12); border: 1px solid rgba(251,191,36,.4); }

/* panels (Gradio's variant="panel" columns) */
.column.panel, div.panel { border-radius: 14px !important; padding: 16px !important; }
.panel-title { font-size: .78rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase;
               color: var(--body-text-color-subdued); margin: 4px 0 6px; }
.mode-card { border-radius: 12px; padding: 12px 14px; margin-top: 6px;
             background: color-mix(in srgb, var(--color-accent) 8%, transparent);
             border: 1px solid color-mix(in srgb, var(--color-accent) 25%, transparent); }
.mode-card b { display: block; margin-bottom: 4px; }
.mode-card .uses { margin-top: 8px; font-size: .78rem; color: var(--body-text-color-subdued); }
.hint { font-size: .8rem; color: var(--body-text-color-subdued); }
#mode-radio label { width: 100%; }

/* chat */
.welcome { text-align: center; max-width: 560px; margin: 0 auto; padding: 8px; }
.welcome h3 { margin-bottom: 6px; }
.welcome .muted { color: var(--body-text-color-subdued); font-size: .88rem; }

/* output areas */
.empty { color: var(--body-text-color-subdued); font-style: italic; }

/* concept chips and about cards */
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { padding: 4px 10px; border-radius: 999px; font-size: .78rem; font-weight: 600;
        color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 11%, transparent); }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px; }
.card { border: 1px solid var(--border-color-primary); border-radius: 14px; padding: 16px 18px;
        background: var(--block-background-fill); }
.card h4 { margin: 0 0 8px; font-size: .95rem; }
.card p, .card li { font-size: .88rem; color: var(--body-text-color); }
.card ul { margin: 0; padding-left: 18px; }
.app-foot { text-align: center; font-size: .78rem; color: var(--body-text-color-subdued); margin: 10px 0 4px; }
"""

THEME = gr.themes.Soft(
    primary_hue="indigo",
    secondary_hue="sky",
    neutral_hue="slate",
    radius_size="md",
    font=["ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Helvetica Neue", "Arial", "sans-serif"],
    font_mono=["ui-monospace", "SFMono-Regular", "Cascadia Mono", "Consolas", "monospace"],
).set(
    button_primary_background_fill="linear-gradient(120deg, *primary_600, *secondary_600)",
    button_primary_background_fill_hover="linear-gradient(120deg, *primary_500, *secondary_500)",
    button_primary_text_color="white",
    block_title_text_weight="600",
    # quiet field labels instead of filled badges
    block_title_background_fill="transparent",
    block_title_background_fill_dark="transparent",
    block_title_text_color="*neutral_700",
    block_title_text_color_dark="*neutral_200",
    block_title_padding="0",
    block_label_background_fill="transparent",
    block_label_background_fill_dark="transparent",
    block_label_text_color="*neutral_600",
    block_label_text_color_dark="*neutral_300",
)


# --------------------------------------------------------------------------- dynamic pieces
def header_html() -> str:
    """The banner with a live sign-in pill (re-checked on every page load)."""
    info = B.plan_status(refresh=True)
    if info.ok:
        pill = '<span class="pill"><span class="dot"></span>Claude Max plan · signed in</span>'
        note = ""
    else:
        pill = '<span class="pill"><span class="dot warn"></span>Not signed in</span>'
        note = ('<div class="status-note"><b>Claude Code isn\'t signed in in this container.</b> The checker and the '
                'local model work; for chat, run <code>Start-AI.cmd -SignIn</code> on your computer.</div>')
    logo = "/gradio_api/file=" + str(LOGO) if LOGO.exists() else ""
    img = f'<img src="{html.escape(logo)}" alt="">' if logo else ""
    return (
        f'<div class="hdr"><div class="hdr-brand">{img}<div><h1>{TITLE}</h1><p>{html.escape(TAGLINE)}</p></div></div>'
        f"{pill}</div>{note}"
    )


def mode_card(mode: str) -> str:
    title, best, uses = MODE_INFO.get(mode, ("", "", ""))
    return f'<div class="mode-card"><b>{html.escape(title)}</b>{html.escape(best)}<div class="uses">Uses: {html.escape(uses)}</div></div>'


def about_cards() -> str:
    concepts = "".join(f'<span class="chip">{html.escape(c)}</span>' for c in CONCEPTS)
    return f"""
<div class="cards">
  <div class="card"><h4>What's inside</h4><ul>
    <li>Six pipeline models: hybrid retrieval, task decomposition, answer verification, parallelization, caching, pipeline RAG</li>
    <li>Engineering solver with a deterministic checking gate</li>
    <li>Claude Code plugin: <code>build-project</code>, skills, planner / implementer / verifier agents</li>
    <li>A small local transformer for the language-model concepts</li></ul></div>
  <div class="card"><h4>Billing and privacy</h4><ul>
    <li>Model calls go through Claude Code on your Claude <b>Max</b> plan: no API key, nothing billed per token</li>
    <li>The page listens on this computer only (127.0.0.1)</li>
    <li>The image is built locally from your private repository and is never published</li></ul></div>
  <div class="card"><h4>Where your files are</h4>
    <p>Projects from <b>Build a project</b> are saved in the <code>workspace</code> folder next to <code>Start-AI.cmd</code>. Attached files stay in this container's temporary storage.</p></div>
</div>
<p class="panel-title" style="margin-top:18px">The 20 language-model concepts in the local model</p>
<div class="chips">{concepts}</div>
"""


def chat_fn(message, history, mode, model, effort):
    if isinstance(message, dict):  # multimodal textbox: {"text": ..., "files": [...]}
        text, files = message.get("text", ""), message.get("files") or []
    else:
        text, files = message, []
    paths = [f if isinstance(f, str) else (f.get("path") if isinstance(f, dict) else getattr(f, "path", None)) for f in files]
    return B.answer(text, history, mode, model, effort, [p for p in paths if p])


def _short(text: str, n: int = 64) -> str:
    return text if len(text) <= n else text[: n - 1].rstrip() + "…"


def _pick_example(evt: gr.SelectData):
    m, t = EXAMPLES[evt.index]
    return {"text": t, "files": []}, m, mode_card(m)


def _empty(text: str) -> str:
    return f'<p class="empty">{html.escape(text)}</p>'


# --------------------------------------------------------------------------- layout
def build_ui() -> gr.Blocks:
    default_model = os.environ.get("PIPELINE_MODEL", "opus")
    default_effort = os.environ.get("PIPELINE_EFFORT", "high")
    with gr.Blocks(title=TITLE, fill_height=True) as demo:
        header = gr.HTML(header_html(), elem_id="app-header")
        with gr.Tabs(elem_id="main-tabs"):
            # ------------------------------------------------------------- chat
            with gr.Tab("Chat", id="chat"):
                with gr.Row(equal_height=False):
                    with gr.Column(scale=1, min_width=270, variant="panel"):
                        gr.HTML('<p class="panel-title">Mode</p>')
                        mode = gr.Radio(list(B.MODES), value="Chat", label="Mode", show_label=False, container=False, elem_id="mode-radio")
                        mode_help = gr.HTML(mode_card("Chat"))
                        gr.HTML('<p class="panel-title" style="margin-top:14px">Claude model</p>')
                        model = gr.Dropdown(B.MODEL_CHOICES, value=default_model, label="Claude model", show_label=False, allow_custom_value=True, container=False)
                        gr.HTML('<p class="panel-title" style="margin-top:14px">Effort</p>')
                        effort = gr.Radio(B.EFFORTS, value=default_effort, label="Effort", show_label=False, container=False)
                        gr.HTML('<p class="hint" style="margin-top:12px">Higher effort thinks longer and uses more of your plan. '
                                "<b>inherit</b> uses Claude Code's own default model.</p>")
                        mode.change(mode_card, inputs=mode, outputs=mode_help)
                    with gr.Column(scale=3, min_width=420):
                        chatbot = gr.Chatbot(
                            placeholder=WELCOME,
                            height=560,
                            avatar_images=(None, str(LOGO)) if LOGO.exists() else None,
                            buttons=["copy"],
                            show_label=False,
                            elem_id="chatbot",
                        )
                        textbox = gr.MultimodalTextbox(
                            placeholder="Ask anything, or describe the problem. Attach files with the paperclip.",
                            file_count="multiple", label="Message", show_label=False, autofocus=True,
                        )
                        gr.ChatInterface(
                            chat_fn,
                            chatbot=chatbot,
                            multimodal=True,
                            additional_inputs=[mode, model, effort],
                            textbox=textbox,
                            fill_height=False,
                        )
                        # ChatInterface resets the chatbot's examples, so they are set after it. An example fills the box and
                        # switches the mode; it is never sent by itself.
                        chatbot.examples = [{"text": t, "display_text": _short(t)} for _, t in EXAMPLES]
                        chatbot.example_select(_pick_example, outputs=[textbox, mode, mode_help])
            # ------------------------------------------------------------- build
            with gr.Tab("Build a project", id="build"):
                with gr.Row(equal_height=False):
                    with gr.Column(scale=2, min_width=320, variant="panel"):
                        gr.HTML('<p class="panel-title">What should it build or improve?</p>')
                        b_prompt = gr.Textbox(lines=6, label="What should it build or improve?", show_label=False, container=False,
                                              placeholder="e.g. a Python CLI that sizes a steel shaft from torque, speed and safety factor, with tests")
                        with gr.Row():
                            b_folder = gr.Textbox(value="my-project", label="Folder in workspace")
                            b_model = gr.Dropdown(B.MODEL_CHOICES, value=default_model, label="Claude model", allow_custom_value=True)
                        b_effort = gr.Radio(B.EFFORTS, value="high", label="Effort")
                        b_go = gr.Button("Build", variant="primary", size="lg")
                        gr.HTML('<p class="hint">Runs Claude Code\'s <code>build-project</code> skill with its planner, implementer '
                                "and verifier. File edits and shell commands stay inside the container's <code>workspace</code>.</p>")
                    with gr.Column(scale=3, min_width=420, variant="panel"):
                        gr.HTML('<p class="panel-title">Progress</p>')
                        b_out = gr.Markdown(_empty("Progress and the final report appear here."), min_height=360)
                b_go.click(B.build_project, inputs=[b_prompt, b_folder, b_model, b_effort], outputs=b_out)
            # ------------------------------------------------------------- check
            with gr.Tab("Check an answer", id="check"):
                with gr.Row(equal_height=False):
                    with gr.Column(scale=1, min_width=360, variant="panel"):
                        c_task = gr.Textbox(lines=2, label="Task (optional)", placeholder="Find the bending stress for M = 12 kN·m and S = 2.0e-4 m³")
                        c_answer = gr.Textbox(lines=12, label="Worked answer", placeholder="Paste the full working, including the final answer")
                        c_files = gr.File(file_count="multiple", label="Sources to check quoted numbers against (optional)", height=110)
                        c_go = gr.Button("Check", variant="primary", size="lg")
                    with gr.Column(scale=1, min_width=360, variant="panel"):
                        gr.HTML('<p class="panel-title">Findings</p>')
                        c_out = gr.Markdown(_empty("Arithmetic with units, consistency of the final answer, plausibility, "
                                                   "requested deliverables and code syntax. No model call, instant."), min_height=360)
                c_go.click(B.check_answer, inputs=[c_task, c_answer, c_files], outputs=c_out)
            # ------------------------------------------------------------- local model
            with gr.Tab("Local model", id="local"):
                with gr.Row(equal_height=False):
                    with gr.Column(scale=1, min_width=320, variant="panel"):
                        l_prompt = gr.Textbox(value="The pump casing", label="Prompt")
                        l_len = gr.Slider(1, 200, value=40, step=1, label="New tokens")
                        l_temp = gr.Slider(0.0, 2.0, value=0.8, step=0.05, label="Temperature", info="0 = greedy (always the most likely token)")
                        l_k = gr.Slider(0, 200, value=50, step=1, label="Top-k", info="keep the k most likely tokens; 0 = off")
                        l_p = gr.Slider(0.05, 1.0, value=0.9, step=0.05, label="Top-p", info="keep the smallest set with this probability mass; 1 = off")
                        l_seed = gr.Number(value=0, precision=0, label="Seed")
                        l_go = gr.Button("Generate", variant="primary", size="lg")
                    with gr.Column(scale=2, min_width=420, variant="panel"):
                        gr.HTML('<p class="panel-title">Output</p>')
                        l_out = gr.Markdown(_empty("A 0.65M-parameter transformer trained on this project's documents, "
                                                   "for showing the mechanics; its text is not meant to be useful."), min_height=200)
                        gr.HTML('<p class="panel-title" style="margin-top:18px">Implemented in this model</p><div class="chips">'
                                + "".join(f'<span class="chip">{html.escape(c)}</span>' for c in CONCEPTS) + "</div>")
                l_go.click(B.local_generate, inputs=[l_prompt, l_len, l_temp, l_k, l_p, l_seed], outputs=l_out)
            # ------------------------------------------------------------- about
            with gr.Tab("About", id="about"):
                gr.HTML(about_cards())
                with gr.Row():
                    with gr.Column(variant="panel"):
                        gr.HTML('<p class="panel-title">Versions</p>')
                        about = gr.Markdown(B.environment_report())
                with gr.Row():
                    refresh = gr.Button("Check sign-in again", size="sm", scale=0, min_width=180)
                refresh.click(lambda: (header_html(), B.environment_report()), outputs=[header, about])
        gr.HTML('<p class="app-foot">Runs locally in Docker · model calls on your Claude Max plan through Claude Code · '
                "files in <code>workspace/</code></p>")
        demo.load(header_html, outputs=header)
    return demo


if __name__ == "__main__":
    build_ui().queue(default_concurrency_limit=2).launch(
        server_name=os.environ.get("AI_UI_HOST", "0.0.0.0"),
        server_port=int(os.environ.get("AI_UI_PORT", "7860")),
        show_error=True,
        theme=THEME,
        css=CSS,
        favicon_path=str(LOGO) if LOGO.exists() else None,
        allowed_paths=[str(HERE / "assets")],
        footer_links=[],
    )
