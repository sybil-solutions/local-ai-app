# More kinds of model: a design, not a change

**This branch is a draft to think with. It is not meant to be merged.** It adds no code to the app. It holds mock
screens and this note on how Local AI could run more than chat models: image, video, speech and transcription
models, and text models that write in blocks (diffusion models).

The screens are drawn with the app's own styles. **Every number on a screen is a made-up sample.**

## The whole idea

1. **One new page, Create, with a tab for each kind.** Every tab has the same layout.
2. **One model runs at a time, as today.** Opening a tab whose model is not running offers to start it.
3. **A diffusion text model is a text model like any other.** It gets a mark in the list. Nothing else changes.
4. **Each kind is an add-on.** A new install is today's app. A kind is downloaded when you add it.

## Create: one layout for every kind

On the left: the model, one box, at most two choices, one button.
On the right: what is being made now, then what was made earlier. It stays on the machine that made it.

| Images | One image, opened |
|---|---|
| ![](screens/Create-images.jpg) | ![](screens/Create-image-open.jpg) |

| Video | Speech | Transcribe |
|---|---|---|
| ![](screens/Create-video.jpg) | ![](screens/Create-speech.jpg) | ![](screens/Create-transcribe.jpg) |

| Kind | You give | You choose | You get |
|---|---|---|---|
| Images | A description | Shape, how many | Images |
| Video | A description | Shape, length | A clip, after some minutes |
| Speech | Words | A voice | A recording that plays at once |
| Transcribe | A recording, or the microphone | Nothing | The words as text |

## Add-ons: nothing is there until you add it

| Before: a new install | Add-ons | After: only what you added |
|---|---|---|
| ![](screens/Models-before.jpg) | ![](screens/Addons.jpg) | ![](screens/Create-first.jpg) |

A new install is the app as it is today: text models, and no Create page. Models has one more row, "More kinds of
model", which leads to Add-ons (also under Settings). There each kind is one row, like an agent on the Agents page:
Add downloads it, Remove deletes it and keeps what you made.

After you add a kind, Create appears with a tab for that kind only, and Models and Usage show it too. The Create
screens above are a machine with all four added.

**What "Add" downloads.** Its engine and a first model picked for the machine. That is where the size is:

| Part | Size | In the download today |
|---|---|---|
| The Mac app, 0.7.8 | 125 MB, nearly all of it Electron | |
| All of Local AI's own code in it | 0.4 MB | Yes |
| Its pictures and fonts | 0.6 MB | Yes |
| The four Create screens (a guess) | Under 0.1 MB | |
| An engine | Gigabytes | No. Docker fetches it when a model first starts |
| A model | From a few hundred megabytes (a small speech model) to tens of gigabytes | No. Fetched from Models |

So the app's download stays the size it is either way. What an add-on keeps off the machine is the engine and the
model, and what it keeps off the screen is a page the person did not ask for.

**The screens' own code** can go one of two ways. The person sees the same thing in both.

1. *It ships in the app and stays hidden until the kind is added.* Under 0.1 MB more in a 125 MB download, and
   nothing new to build except the list. **Suggested.**
2. *It is downloaded with the add-on, as a signed pack.* Possible: a release already carries a signed list of its
   files with a size and a hash for each (`server/release.js`), and the window loads its pages from the local server.
   The cost is that a pack has to match the app's version, come down again with each update, and go along when the
   app installs itself on another machine. Worth it later if a kind's screens grow heavy, such as a video editor.

## Text that is written in blocks

| What it is | In the list of models |
|---|---|
| ![](screens/Explain-diffusion.jpg) | ![](screens/Models-diffusion.jpg) |

Most text models write one word after another. A diffusion model writes a whole block of text at once and corrects
it over a few passes. For Google's DiffusionGemma that means about five times the speed for one person, lower
scores than Gemma 4 of the same size, and a longer wait for the first words.

It is served like any text model and works with the same agents, so the app only marks it ("Writes in blocks") and
says in one line what the mark means.

## The rest of the app

| Home | Models | Usage |
|---|---|---|
| ![](screens/Home-image.jpg) | ![](screens/Models-kinds.jpg) | ![](screens/Usage-kinds.jpg) |

- **Home** shows whatever is running the way it does today: a name, a few numbers, one main button. For an image
  model the button is "Make images" and the numbers count images.
- **Models** gets a switch for the kind.
- **Usage** gets a tab for each kind, each counted in its own unit (tokens, images, seconds of video, seconds
  spoken, minutes heard).

The same screens at the bar panel's width:

![](screens/Panel-sheet.jpg)

## How it would work underneath

- **The registry says what kind a recipe is** (`text`, `image`, `video`, `speech`, `transcribe`), and whether a
  text model writes in blocks. It already lists speech and transcription models without saying what they are.
- **Each kind has an engine that speaks OpenAI's routes**, so a recipe stays one container, as today:

  | Kind | Engine | Route |
  |---|---|---|
  | Text in blocks | vLLM 0.24 or newer | `/v1/chat/completions` |
  | Images | vLLM-Omni | `/v1/images/generations` |
  | Video | vLLM-Omni | `/v1/videos` |
  | Speech | vLLM-Omni, or Kokoro-FastAPI | `/v1/audio/speech` |
  | Transcribe | vLLM with audio | `/v1/audio/transcriptions` |

- **The app counts what was made itself.** Engines count tokens; none counts images or seconds. The app already
  has a door that passes requests through and counts (`server/meter.js`); the other kinds would go through it.
- **What Create makes is kept in a folder with a size limit**, set under Settings.

## An order to build it in

1. Kinds in the registry and on Models, the mark for diffusion text models, and the Add-ons list.
2. Images.
3. Speech and Transcribe.
4. Video.

## Left out on purpose

These were in the first draft and made it too complicated. Each can come back later as its own step.

- Several models running together, and a voice conversation built from them.
- A queue of video clips, and starting a clip from an image.
- Copying a voice from a clip of your own.
- Live dictation into other windows, speakers, subtitles.
- Settings of their own for diffusion models.

## Open questions

- Is "Create" the right name for a page that also transcribes?
- Do the anonymous usage counts learn the new units?
- Is the screens' code shipped hidden, or downloaded with the add-on? (Shipped hidden is suggested above.)

## Files

- `screens/`: the mock screens as pictures.
- `canvas/project/`: the same screens as an editable design canvas (one HTML fragment for each artboard, and
  `canvas.json` for where each sits).
- `build.mjs`, `mock.css`: what writes them. `node build.mjs` writes the artboards again; `node build.mjs shots`
  also writes `preview/` pages for a browser to photograph.

## Sources

Read on 2026-12-05. Check a flag again before putting it in a recipe.

- DiffusionGemma: <https://huggingface.co/google/diffusiongemma-26B-A4B-it>,
  <https://blog.google/innovation-and-ai/technology/developers-tools/diffusion-gemma-faster-text-generation/>,
  <https://vllm.ai/blog/2026-06-10-diffusion-gemma>, <https://recipes.vllm.ai/Google/diffusiongemma-26B-A4B-it>
- Images: <https://huggingface.co/Tongyi-MAI/Z-Image-Turbo>, <https://huggingface.co/black-forest-labs/FLUX.2-klein-4B>,
  <https://huggingface.co/Qwen/Qwen-Image-2.1>,
  <https://docs.vllm.ai/projects/vllm-omni/en/latest/serving/image_generation_api/>
- Video: <https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B>,
  <https://docs.vllm.ai/projects/vllm-omni/en/latest/serving/videos_api/>
- Speech: <https://huggingface.co/hexgrad/Kokoro-82M>,
  <https://docs.vllm.ai/projects/vllm-omni/en/latest/serving/speech_api/>, <https://github.com/remsky/Kokoro-FastAPI>
- Transcription: <https://docs.vllm.ai/en/latest/serving/online_serving/speech_to_text/>
