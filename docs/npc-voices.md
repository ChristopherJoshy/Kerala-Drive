# Malayalam dialogue

Kerala Drive uses 38 offline Piper speaker profiles. Each has two short scripted lines for each of nine situations, including bus stops, rain, bends, the shore, warning and chase. Pedestrian seeds keep speaker selection consistent. The stock profiles portray fictional characters. No player audio, names or messages are used for generation.

## What the game loads

The 684 performances occupy 6,148,069 bytes in 38 mono MP3 files. Each file is 132–217 kB. The game requests one speaker only when needed and retains at most two decoded banks. Decoding uses browser Web Audio. NPC dialogue goes through its own volume bus and the existing master limiter. If playback fails, the game tries an installed local Malayalam speech voice. The browser speech API has its own gain ceiling and bypasses Web Audio. Independent Malayalam and English captions work even with NPC speech switched off.

## Source and rights review

We used the [Piper Malayalam checkpoint](https://huggingface.co/rhasspy/piper-voices/blob/b35e8d70c72a6e090b48d2886a80bce91d8a9593/ml/ml_IN/google/medium/MODEL_CARD) from the retrained Hi-Fi TTS branch. The [Piper commercial-use guide](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md) lists this exact model with commercial-compatible data. The [voice licensing guidance](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md) says Piper grants no independent model license. Its engine is GPL-3.0-or-later, used only in offline production. No engine, weights, corpus recordings or remote service ship with the game.

The Malayalam data comes from [OpenSLR 63](https://openslr.org/63/), Google, Inc., 2018–2019, He et al. (2020), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The [base model](https://huggingface.co/rhasspy/piper-voices/blob/b35e8d70c72a6e090b48d2886a80bce91d8a9593/en/en_US/hifi_tts_92/medium/MODEL_CARD) was trained from scratch on reader 92 of [OpenSLR 109](https://openslr.org/109/), NVIDIA Corporation, Bakhturina et al. (2021), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The application of ShareAlike to synthetic output is legally unsettled. We release the separate generated dialogue clips under CC BY-SA 4.0 and credit both sources, the base reader and the processing in [the public credits](../frontend/public/credits.txt). Preserve these notices when distributing the clips. No service fee was incurred.

| Additional source checked | Coverage and reason for exclusion |
| --- | --- |
| [IndicVoices-R, Table 3](https://arxiv.org/html/2409.05356v1) | 462 Malayalam contributors, 32,544 utterances and 82.57 h. The [dataset](https://huggingface.co/datasets/ai4bharat/indicvoices_r) lists CC BY 4.0 and gated access. A research speaker count does not establish casting consent. No gated material was used. |
| [ICFOSS IMaSC](https://huggingface.co/datasets/thennal/IMaSC) | Eight speakers, 34,473 pairs, approximately 50 h, CC BY-SA 4.0. No voice cloning or redistribution. |
| [Malayalam-tagged TTS search](https://huggingface.co/api/models?pipeline_tag=text-to-speech&filter=ml&limit=500) | 414 model entries when checked, including multilingual, derivative and restricted models. Scope was a metadata screen. This is no measure of voice count or game rights. [Ceymox Sonia](https://huggingface.co/ceymox/malayalam-piper-sonia) explicitly restricts use. |
| [Azure Speech](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support?tabs=tts) | Two standard neural voices, Sobhana and Midhun. [Pricing](https://azure.microsoft.com/en-us/pricing/details/cognitive-services/speech-services/) lists a 500,000 character monthly free tier. An account and applicable service terms would be needed. |
| [Google Cloud TTS](https://cloud.google.com/text-to-speech/docs/voices) | 30 Chirp 3 HD, four Standard and four WaveNet Malayalam entries. [Pricing](https://cloud.google.com/text-to-speech/pricing) lists US$30 per million characters for Chirp 3 HD and US$4 for Standard or WaveNet after applicable free limits. [Application use is subject to service terms](https://cloud.google.com/text-to-speech/docs/basics). No account or billing was provisioned. |

## Build and audition

Use an isolated Python environment with `piper-tts==1.9.3`, CPU ONNX Runtime, NumPy and SciPy, plus FFmpeg with libmp3lame. Place the exact model and its adjacent JSON configuration from the linked revision in a local directory. The baker validates both SHA-256 digests before running. From the repository root run `python backend/tools/npc_voices.py PATH_TO_MODEL_DIRECTORY`. Keep the generated MP3s and `frontend/src/dialogueTimes.json` together. The original lines and translations live in `frontend/src/dialogue.json`.

Run `backend/.venv/Scripts/python -X utf8 backend/tools/npc_voice_check.py` after installing the frontend dependencies and Playwright with Chrome. This exercises the Web Audio mixer, actual decoded PCM levels, repeated playback, independent captions, and a touch viewport. It does not establish pronunciation or test phone speakers.

For native listening review, open any of the local files from `frontend/public/dialogue` and follow the script in order. Each bank has 18 takes. Compare identical lines across speaker numbers on headphones and a phone speaker. Note the speaker number, situation, first or second take, misheard phrase and preferred wording. Check regional cadence, long vowels and consonants, especially in “വളവിൽ സൂക്ഷിക്കണേ” and “എന്റെ വണ്ടി തട്ടി”. Six sample readings were auditioned during development. Independent native-speaker scoring has not been performed.
