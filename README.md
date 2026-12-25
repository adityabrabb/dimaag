![A drawn head split into parts named Projects, Lessons, People and more. It answers a question, shows the notes it used, and opens up to show the projects inside.](docs/demo.gif)

# Neurodrill

**A second brain that fills itself.** Neurodrill digs through the AI chats,
projects and saved videos you already have and writes up what it finds as
linked notes in [Obsidian](https://obsidian.md). Then it draws them as an
1842 head you can talk to.

Phrenology was nonsense: bumps on a skull say nothing about anybody. This head
is measured from your notes, so a big *Lessons* means you really did learn a
lot the hard way.

## What it does

- **Fills itself.** It finds the chats of [your AI agents](#which-agents), and
  you add a folder of projects or of notes and transcripts. It files what it finds under Projects,
  People, Ideas, Lessons, Tools, Saves, Deadlines, Money, Taste, Goals and
  Days.
- **Tells you what you forgot you had.** A video you saved in April is the
  answer to a problem you typed in November. Neurodrill puts the two side by side
  and quotes both.
- **Answers with sources.** Ask it anything. Each number in the answer opens
  the note it came from.
- **Starts your day.** What is due, what you left open, and what you forgot.
- **Remembers for your AI too.** Claude Code, Codex, Cursor or any other agent
  that speaks MCP can search the same brain. The head lights up when it does.
- **Is only a folder of Markdown.** No account and no database. Delete the
  plugin and the notes are still yours.

![The head says: you forgot you had this. Soak the kite spars overnight and rub them with linseed oil. Two quotes below prove it.](docs/forgot.png)

## Install

You need Obsidian on a computer, and one of these to do the thinking:

- [Claude Code](https://claude.com/claude-code),
  [Codex](https://github.com/openai/codex) or
  [OpenCode](https://opencode.ai), signed in. The best notes.
- [Ollama](https://ollama.com). Free and offline, with simpler notes.
- Nothing. Neurodrill then files projects and notes by rule and answers with
  quotes. Chats wait until somebody can read them.

**From the terminal, for every agent at once:**

```sh
npm install --global https://github.com/adityabrabb/neurodrill/releases/latest/download/neurodrill.tgz
neurodrill setup
```

It finds the agents on your computer, asks which chats it may read, who does the
thinking and which agents may search the brain, and shows the whole plan. Nothing
happens before you say yes. Then the brain opens, and from now on `neurodrill`
alone opens it again:

![The head in the terminal, coloured by how many notes each part holds. Under it a question with two typing mistakes, the answer, and the three notes that fit](docs/terminal.png)

It works like a web search, but over your own notes. It suggests while you type,
puts typing mistakes right, answers in words, and lists the notes that fit. Type
the number of a note to open it, or `/` to see the commands.

You do not need Obsidian for that. If you want the big head and the notes linked
to each other, open the same folder in Obsidian and add the plugin in one of the
two ways below.

**With BRAT.** Install the BRAT plugin, choose *Add beta plugin* and enter
`adityabrabb/neurodrill`.

**By hand.** Download `main.js`, `manifest.json` and `styles.css` from the
[latest release](https://github.com/adityabrabb/neurodrill/releases/latest) into
`<your vault>/.obsidian/plugins/neurodrill/`, then switch Neurodrill on under
*Settings → Community plugins*.

Click the brain icon, choose what it may read, and press **Fill my head**.

The first fill takes a few minutes. After that, a refresh only reads what
changed.

**Only want a look?** Open the folder `demo/brain` as a vault. It belongs to
Mira, who sells kites and does not exist. No model is set there, so it answers
in quotes and sends nothing. To watch a new vault fill itself from her chats,
projects and notes, install the command line below and run this here:

```sh
neurodrill fill --vault ~/mira --owner Mira --model haiku \
                --chats demo/life/chats --projects demo/life/projects \
                --notes demo/life/saves --notes demo/life/notes
```

## What leaves your computer

Nothing is read until you press the button or run `neurodrill fill`, and then only
the folders you chose, which can be outside the vault.

| Who does the thinking | What is sent |
|---|---|
| Claude | To Anthropic, through your own Claude Code login: the text being read, your name, the names of your projects, what you wrote in your notes, and each question with the notes that match it, the titles of the others and the dates ahead |
| Codex | The same, to OpenAI, through your own Codex login. Your own `~/.codex/AGENTS.md` goes along if you have one |
| OpenCode | The same, to the company that runs the model OpenCode is set to. Some free models keep what they are sent |
| Ollama | Nothing. Models that run on Ollama's own servers are refused |
| Nobody | Nothing |

- **An agent you connect is a separate choice.** Give an online agent the tools
  or the skill below, and whatever it reads from the
  brain goes to the company behind it, whoever does the thinking here.
- **From chats** it takes what you typed or pasted, the end of each reply, and
  the summary Claude Code writes when a chat grows too long. Files your agent
  read and commands it ran are skipped, though a summary can mention them.
  Another agent's database is only ever opened for reading.
- **From projects** it takes the README, the names of files and packages, the
  repository's address and recent commit messages, not your code.
- **Keys, tokens and passwords are masked** before a model or an agent sees
  anything. This works by pattern, so one with nothing to give it away, such
  as a password alone on a line, can slip through.
- **Phone numbers and addresses** are sent like any other text. The model is
  told to keep them out of the notes, which is a request, not a guarantee. With
  nobody thinking, they are copied as they are.
- **It starts two programs:** `git`, to read history, and the agent you chose to
  do the thinking. That agent gets no tools, so a trap hidden in a chat has
  nothing to use. `connect` also has `claude` add the brain to its own settings.
- **The hidden folder `.neurodrill`** in your vault holds the settings, the
  model's answers and your last 200 questions. If you sync or publish the
  vault, they go along.
- No telemetry, no ads, and no server of mine.

## What it does to your notes

- Neurodrill writes inside one marked block in each note and keeps five properties
  at the top: `kind`, `aliases`, `first`, `updated` and `facts`. An alias you
  add there yourself is replaced at the next refresh. The rest is yours. It
  never changes a word of it, and your words win when the two disagree.
- In a vault you already use, the plugin keeps to one folder of its own. The
  command line does not, so give it a folder made for the brain.
- Every fact has its date and where it came from.
- A note is removed only when nothing stands behind it any more and you wrote
  nothing in it. It goes to the bin you chose in Obsidian, or to the vault's
  `.trash` folder from the command line.
- When something cannot be read, it says so and keeps the old notes.

![A note about the kite shop, with what is true right now, what is coming up and what is still open](docs/note.png)

## For your agent and your terminal

```sh
neurodrill                                      # open the brain and search
neurodrill setup                                # everything, one yes
neurodrill fill                                 # read what is new
neurodrill ask      "what did I decide about pricing?"
neurodrill today
neurodrill remember "The client wants blue, not green."
neurodrill connect                              # agents you added later
neurodrill disconnect                           # take it out of all of them
```

Setup remembers the folder. Add `--vault <folder>` for another brain. In a
script, or when an agent runs it, `ask` prints the notes that fit and leaves the
answer to whoever asked.

`neurodrill --help` lists every flag. `connect cursor` does only Cursor. It adds
one entry to the agent's own settings, reads the file back, and leaves it alone
when anything else would change or the file has a mistake in it.

A connected agent has four tools: `brain_ask`, `brain_read`, `brain_today` and
`brain_remember`. What it remembers waits in the inbox until the next refresh.
An agent that is not in the list can run `neurodrill mcp --vault ~/brain` as an MCP
server. Prefer a skill? Copy `skill/` to `~/.claude/skills/neurodrill/`.

### Which agents

| | Reads its chats | Can search the brain | Can do the thinking |
|---|---|---|---|
| Claude Code, Codex, OpenCode | yes | yes | yes |
| Gemini CLI, Qwen Code, iFlow, Copilot CLI, Cursor, Goose, Crush, Cline CLI, Kilo, Droid, Amp, Continue, Kimi, Kiro, Grok, Vibe, Hermes, OpenClaw | yes | yes | |
| Pi, Oh My Pi | yes | | |
| Antigravity | | yes | |
| Aider | yes, with `--chats <your projects>` | | |

Claude Code, Codex, OpenCode and Continue were tried on real chats. The others
follow what is known of each agent's files and were tested on made-up chats, so
if yours comes out wrong or empty, please
[open an issue](https://github.com/adityabrabb/neurodrill/issues). OpenCode, Kilo,
Goose, Crush and Hermes keep a database, which takes Node 22.13 to read.

**Code maps.** If you use [Graphify](https://github.com/Graphify-Labs/graphify),
give Neurodrill the folder that holds its output. Each project's note then says how
large the code is and what most of it hangs off.

## Put your own face on it

Save a `head.json` in the `.neurodrill` folder of your vault and that head is used
in place of the 1842 one: a few SVG paths, the outline of the skull, and where
the eye and mouth are. [`portrait.ts`](src/plugin/portrait.ts) describes every
part. *Save as picture* turns the result into a poster with your name, the day
and the counts on it, and never the title of a note.

## Build it

```sh
npm ci
npm run verify                      # types, lint, tests, build
node scripts/install.mjs <vault>    # copy the plugin into a vault
```

`src/core` does the reading, filing and linking and knows nothing about
Obsidian. `src/plugin` draws the head, and `src/cli` is the terminal and the
MCP server.

## Its helpers

Made on the way, and useful without it:

- [Lowkey](https://github.com/adityabrabb/lowkey) hides passwords in any text
  before you give it to an AI.
- [Rapsheet](https://github.com/adityabrabb/rapsheet) finds what a public
  repository gives away about you.
- [Crashout](https://github.com/adityabrabb/crashout) takes back your changes one
  at a time and shows which ones no test would miss.

## Thanks

- **The head** is *The Symbolical Head, illustrating all the phrenological
  developements of the human head*, Fowler & Strachan, 1842, from the
  [Library of Congress](https://lccn.loc.gov/90713998). Public domain,
  mirrored and traced.
- **The type** is Rozha One and IM Fell English, both under the SIL Open Font
  License. The licences are in `art/fonts`.
- **Where agents keep their chats** I learned from
  [agentsview](https://github.com/kenn-io/agentsview), and where they list their
  servers from [add-mcp](https://github.com/neondatabase/add-mcp).
- **The ideas** owe a lot to [GBrain](https://github.com/garrytan/gbrain) and
  Graphify. Neurodrill is not affiliated with or endorsed by either of them, or by
  Obsidian or Anthropic.

MIT licence.
