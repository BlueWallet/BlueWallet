---
name: bluewallet-layers
description: The layers of the BlueWallet port (fixes, web2, anycoin, master), which layer a change goes in, what stays identical to upstream, and the full commit commands through the layers. Use before editing any BlueWallet file and before giving a commit command for one.
---

# BlueWallet layers

The port is one git repository with a branch per layer. Each branch is
checked out in its own directory (a git worktree). A layer holds the layer
above it plus its own changes. Merges go only down this list, never up.

| Layer | Branch | Directory | Holds | Commit prefix |
|---|---|---|---|---|
| BlueWallet | `upstream/master` | (remote `upstream`) | BlueWallet as it is | |
| fixes | `fixes` | `~/BlueWallet-fixes` | fixes to BlueWallet's own code, to offer them | `fixes: ` |
| web | `web2` | `~/BlueWallet-web` | the web port on lif-kernel | `web: ` |
| anycoin | `anycoin` | `~/BlueWallet-anycoin` | BlueWallet's files made coin-neutral | `anycoin: ` |
| LIF | `master` | `~/BlueWallet-lif` | the LIF coin | `lifcoin: ` |

`~/BlueWallet-lif` holds the real `.git`: do not delete or move it.

## Which layer a change goes in

The first layer in the table that it belongs to:

- A bug in BlueWallet's own code, not about the web: `fixes`.
- The web port: `web2`. All of it is under `web/` and in the `lif` section
  of `package.json`.
- An original file made to work for any coin: `anycoin`. It adds no coin,
  does not mention LIF, and Bitcoin behaves as in `web2`.
- LIF itself: `master`. New files under `lifcoin/`, plus small hooks.

## What stays identical to upstream

In `web2`:

- The original BlueWallet files.
- `package.json` outside its `lif` section. Also the main `dependencies`
  list: a line there is BlueWallet's, even when the port does not need it.
- The root `CLAUDE.md` (BlueWallet's own; `web/CLAUDE.md` is the port's).

Before editing a line, check whose it is:

```
git -C ~/BlueWallet-web show upstream/master:package.json | grep '"assert"'
```

If upstream has the line, it is not changed in `web2`. A cleanup of the port
touches only `web/` and the `lif` section.

## Commit commands

The user commits and pushes. A commit command for a BlueWallet change is
full: the commit in the layer of the change, then a merge and a push in
every layer below it. One block for the repository, a `cd` per directory,
`git status --short` first, exact file names (never `git add -A` or `.`).

A change in `web2`:

```
cd ~/BlueWallet-web && \
git status --short && \
git add web/SKILL.md && \
git commit -m "web: SKILL.md: the layers and their commit commands" && \
git push && \
cd ~/BlueWallet-anycoin && \
git status --short && \
git merge --no-edit web2 && \
git push && \
cd ~/BlueWallet-lif && \
git status --short && \
git merge --no-edit anycoin && \
git push
```

- A change in `fixes` starts in `~/BlueWallet-fixes`, and adds
  `cd ~/BlueWallet-web` with `git merge --no-edit fixes` before the rest.
- A change in `anycoin` starts in `~/BlueWallet-anycoin`; a change in
  `master` is only the commit and push in `~/BlueWallet-lif`.
- A merge that reports a conflict stops the sequence: resolve it in that
  directory, then run the rest.
- BlueWallet commands are not put in one sequence with another repository
  (lif-kernel, lif-coin).
- BlueWallet work is not logged in any `prompt.txt`.
