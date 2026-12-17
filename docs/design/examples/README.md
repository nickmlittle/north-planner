# Design examples

Static HTML pages that apply the [design system](../design-system.md) to real North workflows with synthetic data. They are design proposals, not the app: figures are illustrative and nothing here ships.

Each page is responsive, so one file shows a state at every width. [home/payday.js](home/payday.js) is the one shared script: it shows and hides done steps, including one someone else made, remembering that for the session, ticks and unticks steps with Sent it and Undo, confirms a copy or says it failed, and after Not yet opens Home with focus on Confirm your pay, for any page whose markup opts in. [tokens.css](tokens.css) holds the provisional tokens the examples share.

| Page | Scenario |
| --- | --- |
| [home/quiet.html](home/quiet.html) | Home, quiet mid-month |
| [home/attention.html](home/attention.html) | Home, needs attention: a bill short before Friday and a grocery forecast over plan |
| [home/payday-expected.html](home/payday-expected.html) | Home, payday expected today: Ada confirms how much of her varying pay arrived |
| [home/payday-not-yet.html](home/payday-not-yet.html) | Home, pay not yet in: after Not yet, Home returns to its usual order and “Confirm your pay” leads Things to do |
| [home/payday-one-paid.html](home/payday-one-paid.html) | Home, one person paid: Ada’s two remaining moves, each with Copy and Sent it, while the joint pot moves wait for Ben. The done step folds |
| [home/payday-mine-done.html](home/payday-mine-done.html) | Home, your moves done: all three of Ada’s moves ticked and folded behind “All 3 moves done”, each with Undo, while the joint pot moves wait for Ben |
| [home/payday-complete.html](home/payday-complete.html) | Home, payday complete: on Ben’s payday, “January is funded” leads and the card becomes a receipt, Ada’s pay and Ben’s written the same way, with no other checks or controls. The card leaves Home the next morning |

Serve this folder locally and check each page at 375 × 812 and 1440 × 900:

```sh
python3 -m http.server 5180 --directory docs/design/examples
```

Then open `http://localhost:5180/home/quiet.html`.
