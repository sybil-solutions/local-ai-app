# More kinds of model: a design, not a change

**This branch is a draft to think with. It is not meant to be merged.** It adds no code to the app. It holds mock
screens and this note on how Local AI could run five kinds of model beyond the chat models it runs today:

- text models that write **in blocks** (diffusion models),
- **image** models,
- **video** models,
- **speech** models (text in, a voice out),
- **transcription** models (a voice in, text out).

The screens are mock-ups drawn with the app's own styles (`mock.css` copies them from `web/style.css`).
**Every number on a screen is a made-up sample**, except where this note gives its source.
Facts about models and engines were read from their own pages on 2026-12-05 and are listed under
[Sources](#sources); check a flag again before putting it in a recipe.

## The short version

| Kind | What you do with it | Where in the app | Counted in |
|---|---|---|---|
| Text | Open an agent | Home, as today | tokens |
| Text, in blocks | Open an agent | Home, as today, with one number changed | tokens |
| Images | Describe an image, or change one | Create › Images | images |
| Video | Describe a clip, or start from an image | Create › Video, with a queue | seconds of video |
| Speech | Type words, pick a voice | Create › Speech | seconds spoken |
| Transcribe | Give a file, or talk | Create › Transcribe | minutes heard |

Three decisions carry the whole design:

1. **A text model that writes in blocks is still a text model.** Same address, same agents. It needs a mark, two
   settings and one different number, not a screen of its own.
2. **The other four kinds get one new page, Create**, with a tab each. Text models have agents to open. Nothing
   plays that part for an image or a voice, so the app has to be the place where you use them.
3. **Several models can run together**: one text model as today, plus at most one model of each other kind, as
   long as they fit in memory. A voice model is tiny beside a text model, and speech with transcription and a text
   model together is what a voice conversation needs.

## 1. Text that is written in blocks

![Two ways to write](screens/Explain-diffusion.jpg)

**What it is.** Nearly every text model writes one token after another. A diffusion text model fills a block with
noise and corrects the whole block together, pass after pass. Google's DiffusionGemma 26B-A4B works on blocks of
256 tokens for at most 48 passes, stops early once a block settles, keeps the block and starts the next one, so an
answer can be any length.

**What it is for.** Speed for one person. vLLM measured about 1,000 tokens a second on an H100, about five times
the usual model of the same size, and Google reports over 700 on an RTX 5090. Google suggests it for editing text
in place, filling in code, and fast local use by a few people.

**What it costs.**

- Quality is lower. On Google's own card it is below Gemma 4 on nearly every test (LiveCodeBench 69.1 against 77.1).
- The first words come late, about ten times later, because a whole block must finish first.
- It takes four requests at once at most.
- Only vLLM serves it today (0.24 or newer). llama.cpp has a command-line tool for it and no server yet.

**What changes in the app.** Three small things, and nothing else:

| Screen | Change |
|---|---|
| ![](screens/Models-diffusion.jpg) | **Models.** A "Writes in blocks" mark beside Vision, Thinking and Tool calls. A short note in plain words on what that means. A "First words" row among the facts. "Requests at once" says "4 at most". |
| ![](screens/Edit-diffusion.jpg) | **Edit.** Two more settings: the block's length and the most passes over it. Both are server settings in vLLM (`--diffusion-config`), so they belong on Edit, where a change restarts the model. The 8 under "Requests at once" cannot be chosen. |
| ![](screens/Home-diffusion.jpg) | **Home.** "Prefill tok/s" gives its place to "First words", the number that tells you how this model feels. The line under the name ends in "writes in blocks". |

The list of kinds on Models (All, Text, Images, …) is the same switch on every Models screen below.

## 2. Create: one page for everything that is not chat

A new entry in the top bar, between Models and Agents. Four tabs. Every tab has the same two halves:

- **Left: what you ask for.** The model the tab works with (and the way to another), the words, a few choices, one
  main button. Choices a model does not have are shown switched off with the reason, not hidden.
- **Right: what was made.** The thing being made now, then everything made earlier. It all stays on the machine
  that made it, with its size shown, and Settings › Storage sets a limit on it.

A tab with no model running shows the model the registry recommends for the machine and a Start button, with what
it needs ("needs 6 GB · GPU 1 has 8 GB free").

### Images

| | |
|---|---|
| ![](screens/Create-images.jpg) | ![](screens/Create-image-open.jpg) |

- Shape is three words (Square, Wide, Tall); the size in pixels follows from the model.
- Steps, seed and guidance sit in a small table under the choices: most people never touch them, and distilled
  models fix some of them (Z-Image Turbo: 8 steps, no guidance).
- An opened image shows everything needed to make it again. From it: **More like this** (same words, a new seed),
  **Change it** (sends it to a model that edits images) and **Make a clip from it** (sends it to the video tab).
- **Progress.** Not every engine reports steps. Where it does, the tile fills and shows a soft preview. Where it
  does not, the app shows the time passed against the time the recipe measured.

To start with: Z-Image Turbo (6B, 8 steps, fits 16 GB), FLUX.2 klein 4B (4 steps, about 13 GB) and Qwen-Image 2.1
(makes and edits, up to 10 images to start from).

### Video

![](screens/Create-video.jpg)

- A clip takes minutes (Wan2.2 TI2V 5B: 720p, 5 seconds, "under 9 minutes" on a 24 GB card), so asking for one
  **adds it to a queue**. The queue lives in the app's server, not in the window: clips keep rendering with the
  window closed, and Home shows how far the current one is.
- This is the one kind that usually needs a whole GPU. Before it starts, the app says what it will stop
  ("the image model is stopped while it renders") and starts it again afterwards.
- Length and size offer only what the model can make. Sound is a switch that only some models have (LTX-2.5 makes
  sound with the picture; Wan2.2 does not).

### Speech

| | |
|---|---|
| ![](screens/Create-speech.jpg) | ![](screens/Create-voices.jpg) |

- Sound starts playing while the rest is still being made, and the words light up as they are spoken.
- **Voices** lists the ones that come with the model (Kokoro: 54 voices in 8 languages), each with a sample to play.
- **A voice of your own** needs a model that can copy one (Chatterbox, Qwen3-TTS), a clip of 10 to 30 seconds, and
  a tick that the voice is yours or you have permission. The app says when a model marks what it makes
  (Chatterbox puts an inaudible watermark in every output). Clips and voices never leave the machine.
- "Copy the address for agents" gives the route an agent can call, so an agent can talk.

### Transcribe

| | |
|---|---|
| ![](screens/Create-transcribe.jpg) | ![](screens/Create-live.jpg) |

- **A file**: drop a recording, get text with times and speakers, save it as text or as subtitles (SRT, VTT).
  The engines take 25 MB at most in one request, so the app cuts a long file into pieces and joins the answers.
- **Live**: words appear as you speak. The newest words are grey until the model is sure of them. "Wait before
  writing" is the model's own delay (Voxtral Realtime: 0.48 s by default). One switch types into the window you are
  using instead, which makes the app a dictation tool.
- Telling speakers apart and a time for each word depend on the model, so each is a switch that is off with a
  reason when the model cannot do it.

## 3. What changes across the app

| | |
|---|---|
| ![](screens/Home-several.jpg) | **Home with several models.** The text model keeps Home. The others are listed in an "Also running" block with their kind and memory, and the GPU block shows each model's share of a card. The pill in the top bar counts them ("+3"). |
| ![](screens/Home-by-kind.jpg) | **Home for each kind.** When the only model running is not a text model, Home shows it the same way: a name, a line, four numbers, one main button. The numbers and the button's word change with the kind. |
| ![](screens/Models-kinds.jpg) | **Models.** One switch for the kind. A model's facts are the ones that matter for its kind (seconds for an image, steps, largest image, memory). Models the machine cannot start are listed with the reason, as today. |
| ![](screens/Usage-kinds.jpg) | **Usage.** One tab for each kind, each counted in its own unit. Tokens and images are never added together. |
| ![](screens/Settings-endpoints.jpg) | **API endpoints.** One address for every kind. Each request goes to the running model of its kind. |

The same screens at the bar panel's width:

![](screens/Panel-sheet.jpg)

## 4. How it would work underneath

### A recipe says what kind it is

The registry gives every model and recipe a `kind` (`text`, `image`, `video`, `speech`, `transcribe`), and a text
recipe that writes in blocks says so (`writes: "blocks"`). It already lists speech and transcription models
(Whisper, Parakeet, Canary, Voxtral, Kani, Orpheus) without saying what they are, and has transcription
benchmarks. Each kind brings its own facts:

| Kind | Speed measured as | Other facts |
|---|---|---|
| Text, in blocks | tokens a second, and seconds to the first words | block length, most passes, most requests at once |
| Images | seconds for an image at a stated size and steps | steps, largest size, edits or not, images to start from |
| Video | seconds of work for a second of clip | longest clip, sizes, frame rate, sound or not, starts from an image or not |
| Speech | times faster than speech, seconds to first sound | voices, languages, copies a voice or not, marks its output or not, licence |
| Transcribe | times faster than speech | languages, word times, speakers, live or not, word error rate |

Licences matter more here than for text: several of the best image and voice models are not for commercial use.
The model's page should show the licence in a line of its own.

### Engines

| Kind | First choice | Why | Also |
|---|---|---|---|
| Text, in blocks | vLLM 0.24 or newer | The only server for DiffusionGemma; the container is the one the app starts today | SGLang for LLaDA and others |
| Images, video | vLLM-Omni | OpenAI's routes for images and for video jobs; one model per server, like today's recipes | SGLang (reports progress); stable-diffusion.cpp for small or non-NVIDIA cards (reports steps and previews) |
| Speech | vLLM-Omni | `/v1/audio/speech`, a voice list, streaming | Kokoro-FastAPI for the small default |
| Transcribe | vLLM with audio | `/v1/audio/transcriptions`, and `/v1/realtime` for live | speaches (faster-whisper) for small cards |

ComfyUI is left out on purpose for now: it has no OpenAI routes and works on graphs, which is another app's worth
of screens.

### One front door

Today the app counts tokens by reading each engine's own counters. No engine counts images or seconds of speech
that way. The app already has a door of its own for engines without counters (`server/meter.js` passes requests
through and counts what comes back). The design makes that door the address for every kind:

- it sends each request to the running model of its kind, by route;
- it counts what was made (images, seconds, minutes) in the kind's own unit;
- it keeps what Create shows on the right: the image, clip or recording, and what was asked for;
- it holds the video queue, and cuts long recordings into pieces.

### Starting more than one model

A model starts if its memory fits in what is free on a GPU. If it does not, the app names what it would stop and
asks. One model of a kind at a time. The text model is never stopped without asking.

## 5. An order to build it in

1. **Kinds in the registry and on Models**, and diffusion text models (mark, two settings, first words). Small, and
   useful by itself.
2. **Several models at once**, the front door, and usage in more than one unit. Nothing new to see yet, but
   everything after depends on it.
3. **Transcribe and Speech.** Small models that fit beside a text model on most cards, and the two that work best
   in the bar panel.
4. **Images.**
5. **Video**, with the queue.
6. Later: **Talk**, a voice conversation made of the three models from step 3 behind `/v1/realtime`.

## 6. Questions to settle

- **Is Create the right name?** It fits images, video and speech. Transcribing is not creating. "Studio" is taken by
  Local Studio.
- **Several models at once, or one at a time?** The design assumes several. One at a time is far less work, and
  rules out voice conversations and makes "Make a clip from it" a swap of models.
- **How much of this belongs in the bar panel?** Drawn here: Home, Images, Speech and live transcription.
- **Anonymous usage counts.** Today they count tokens. Other kinds would need their own counters, or stay uncounted.
- **Where made things are kept**, and the default limit on their size.

## Files

- `screens/`: the mock screens as pictures.
- `canvas/project/`: the same screens as an editable design canvas (one HTML fragment for each artboard, and
  `canvas.json` for where each sits).
- `build.mjs`, `mock.css`: what writes them. `node build.mjs` writes the artboards again; `node build.mjs shots`
  also writes `preview/` pages for a browser to photograph.

## Sources

Read on 2026-12-05.

- DiffusionGemma: <https://huggingface.co/google/diffusiongemma-26B-A4B-it>,
  <https://blog.google/innovation-and-ai/technology/developers-tools/diffusion-gemma-faster-text-generation/>,
  <https://vllm.ai/blog/2026-06-10-diffusion-gemma>, <https://recipes.vllm.ai/Google/diffusiongemma-26B-A4B-it>,
  <https://unsloth.ai/docs/models/diffusiongemma>, <https://github.com/ggml-org/llama.cpp/pull/24423>
- Other diffusion text models: <https://docs.sglang.io/docs/supported-models/diffusion_language_models>,
  <https://huggingface.co/nvidia/Nemotron-Labs-Diffusion-8B>
- Image models: <https://huggingface.co/Tongyi-MAI/Z-Image-Turbo>,
  <https://huggingface.co/black-forest-labs/FLUX.2-klein-4B>, <https://huggingface.co/Qwen/Qwen-Image-2.1>,
  <https://huggingface.co/black-forest-labs/flux-3-image-klein>, <https://huggingface.co/MiniMaxAI/MiniMax-H3-Image>
- Image engines: <https://docs.vllm.ai/projects/vllm-omni/en/latest/serving/image_generation_api/>,
  <https://docs.sglang.io/diffusion/api/openai_api.html>,
  <https://github.com/leejet/stable-diffusion.cpp/blob/master/examples/server/api.md>,
  <https://docs.comfy.org/development/comfyui-server/comms_routes>
- Video: <https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B>, <https://huggingface.co/tencent/HunyuanVideo-1.5>,
  <https://huggingface.co/Lightricks/LTX-2.5>, <https://docs.vllm.ai/projects/vllm-omni/en/latest/serving/videos_api/>
- Speech: <https://huggingface.co/hexgrad/Kokoro-82M>, <https://huggingface.co/ResembleAI/chatterbox>,
  <https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice>,
  <https://docs.vllm.ai/projects/vllm-omni/en/latest/serving/speech_api/>, <https://github.com/remsky/Kokoro-FastAPI>
- Transcription: <https://docs.vllm.ai/en/latest/serving/online_serving/speech_to_text/>,
  <https://huggingface.co/mistralai/Voxtral-Mini-4B-Realtime-2602>, <https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3>,
  <https://github.com/speaches-ai/speaches>
- Voice conversations: <https://github.com/huggingface/speech-to-speech>,
  <https://docs.vllm.ai/projects/vllm-omni/en/latest/serving/realtime_openai_duplex_api/>

Not checked against a source, and only samples on the screens: Z-Image Turbo's largest image and download size,
every speed that is not quoted above, Kokoro's "faster than speech" figure, and the memory each model is shown using.
