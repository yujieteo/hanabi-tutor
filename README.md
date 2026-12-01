# Hanabi Tutor

[Play Hanabi Tutor](https://teoyujie.org/hanabi/)

Learn five-colour Hanabi with two to five players. Start with the human table agreement: when you give the next player a colour clue, they play the newest matching card. Other clues simply give information. New cards enter on the right.

Play with local bots or pass one device between human players. Preview a move, read the advice, and confirm when ready. Review completed turns to compare what the player knew then with what worked on that deal. Computer rankings estimate final scores under a particular policy.

## Run locally

Download `index.html` and open it in a modern browser with JavaScript enabled. The game and its scoring worker run locally. No account, installation or build step is required.

## Source and license

The application lives in `index.html`. It is licensed under the GNU General Public License, version 3 only. See [LICENSE](LICENSE).

The tutor was written as a standalone learning tool. [Hanabi Live](https://github.com/Hanabi-Live/hanabi-live) was an interface reference, and this project uses the same GPLv3 license. Hanabi was designed by Antoine Bauza. The algorithmic table’s clue code was inspired by [Cox et al.](https://doi.org/10.4169/math.mag.88.5.323).

[Read the lesson on teoyujie.org](https://teoyujie.org/essays/hanabi-tutor/). To check clue conventions and simulate complete games at every table size, run `node test.cjs`.

For a host with a same-origin Content Security Policy, run `python3 build-hosted.py path/to/webroot/hanabi`. This emits the page, stylesheet, application script and Web Worker as separate files.
