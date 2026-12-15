# Many panels, one website (hub + workers)

One panel is the **hub** (website, admin panel, Telegram, main bot). Every other panel is a **worker** that only runs linked numbers.
Visitors always use the hub's website. The hub hands each new number to the least busy panel. If a panel stops, its numbers move to another panel by themselves (about 45 seconds).

## 1. Database (once)
MongoDB Atlas -> create a FREE cluster (M0, AWS Mumbai) -> Database Access: add a user -> Network Access: allow `0.0.0.0/0` -> Connect -> Drivers -> copy the `mongodb+srv://...` link.
Use only letters and numbers in the password (or URL-encode it).

## 2. Hub panel (the one with the website and ngrok.txt)
Add to the panel's environment / `.env`:
```
MONGODB_URI=mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/
ROLE=hub
WORKER_NAME=panel1
CLUSTER_CAP=10      # numbers this panel may run itself (0 = hub runs none)
```
Existing linked numbers on the hub are moved into the database automatically after the first start.

## 3. Every extra panel (worker)
Upload the SAME bot zip (the new one). Start command stays `npm start` (or whatever you use now). Environment:
```
MONGODB_URI=<exactly the same as the hub>
ROLE=worker
WORKER_NAME=panel2       # different on every panel: panel2, panel3 ...
CLUSTER_CAP=20           # how many numbers this panel may run
```
Workers need NO website link, no ngrok, no port, no Telegram token and no main-bot login.
Do NOT copy the hub's `session/` folder to workers.

## 4. Check
Admin panel -> **Workers** tab: every panel with its load and numbers.
Test: link a number on the website, then stop one panel: its numbers appear on another panel within about a minute.

## Good to know
* One number runs on ONE panel at a time (this stops WhatsApp from logging the number out).
* Change `CLUSTER_CAP` per panel to match how strong it is. When all panels are full, the website says "No bot server has free space".
* Settings and bot profile edits made on the website reach the panel that runs the number within a few seconds.
* Leave `MONGODB_URI` empty to run exactly as before (single panel).
* The shared database holds the numbers' login keys: keep the MONGODB_URI private.
