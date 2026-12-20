# Play with friends through a free link (pnpm share)

`pnpm share` runs the game on your Mac and gives you a free web link that friends anywhere can
open. It is for testing with friends before we choose real hosting (docs/adr/0062).

- **Free:** it uses Cloudflare's Quick Tunnels. You need no account and no domain.
- **Your Mac is the server:** it must stay on, awake and online while you play.
- **A new link every time:** each `pnpm share` makes a new random address, such as
  `https://quiet-river-test-run.trycloudflare.com`. Send the new one to your friends each time.
- **Your leagues are kept:** it uses the same database as `pnpm dev`, so leagues, room codes and
  seasons stay between runs.
- **Sign-in:** with Google, or with a 6-digit code sent by email. Google only accepts addresses
  you have registered, so each start you add the new link's address in Google Cloud Console
  (step 4). Email codes work straight away.
- **Real speed:** the auction timer is the real 10 seconds, with the real matchday timings.

## 1. Install Cloudflare's program (once)

In Terminal:

```bash
brew install cloudflared
```

## 2. Let the game send email from your Gmail (once, about 3 minutes)

The game sends each sign-in code from your Gmail address. Gmail needs an **app password** for this,
which is a separate 16-letter password, not your normal one.

1. Open <https://myaccount.google.com/security> and make sure **2-Step Verification** is **On**.
   App passwords exist only when it is on.
2. Open <https://myaccount.google.com/apppasswords>. Type the name `Auction Arena` and press
   **Create**.
3. Google shows 16 letters in four groups, such as `abcd efgh ijkl mnop`. Copy them now, because
   Google shows them only once.
4. Open `.env` in the project folder and fill in these two lines. Use your own Gmail address, write
   the 16 letters **without spaces**, and write the `@` in the first part as `%40`:

   ```
   SMTP_URL=smtps://yourname%40gmail.com:abcdefghijklmnop@smtp.gmail.com:465
   EMAIL_FROM=Auction Arena <yourname@gmail.com>
   ```

Never share `.env` or paste it anywhere. Git already leaves it out. Gmail sends at most about 500
emails a day, which is plenty for sign-in codes.

## 3. Play

1. Open **Docker Desktop** and wait until it is running.
2. Stop `pnpm dev` if it is running, because both need the same ports.
3. In Terminal, in the project folder, run:

   ```bash
   pnpm share
   ```

   The first start builds the web app, which takes about a minute. Then it shows the link in a box.
4. **Google sign-in (each start, about 1 minute).** Under the link, the command prints an address
   ending in `/api/auth/callback/google`. Copy it, then:
   - open <https://console.cloud.google.com/apis/credentials> with the Google account that made
     the game's sign-in client;
   - under **OAuth 2.0 Client IDs**, click your web client;
   - under **Authorised redirect URIs**, press **Add URI**, paste the address, and press **Save**.

   Google can take a few minutes to accept it; until then the Google button gives an error, but
   email codes work. You can delete old `trycloudflare.com` addresses from that list at any time.
5. Send the link to your friends, for example on WhatsApp. Each friend:
   - opens the link;
   - presses **Continue with Google**, or types their email, presses **Email me a code** and types
     the 6-digit code from their inbox (it may be in the spam folder the first time);
   - confirms they are 18 or older and picks a name;
   - joins your league with its **room code** and **password**.
6. Keep the Terminal window open and your Mac **plugged in** with the lid open. The command keeps
   the Mac awake by itself while the link is open.
7. To finish, press **Ctrl-C** in that window. The link stops working at once, and the next
   `pnpm share` makes a new one.

## If something goes wrong

- The command lists **what to fix in `.env`** and stops. Fix it and run it again.
- **"port 3000 is in use"** or **"port 5173 is in use"**: stop `pnpm dev`, or close the other
  Terminal window that is running the game.
- **Google says "redirect_uri_mismatch":** the address from step 4 is not added yet, or Google has
  not accepted it yet. Check it was saved for this run's link, wait a few minutes, or use an email
  code meanwhile.
- **No code arrives:** look in the spam folder. Check that the 16 letters in `SMTP_URL` have no
  spaces, and that the `@` before `gmail.com:` is written as `%40`. The server's own messages are in
  `.share/server.log`.
- **The link stops working mid-game:** your Mac went to sleep, lost Wi-Fi, or the window was
  closed. Run `pnpm share` again and send the new link. The auction picks up where it was.
- Logs for each part are in the `.share/` folder: `tunnel.log`, `server.log` and `web.log`.

## Good to know

- Anyone who has the link can open the sign-up page, so send it only to your friends. A league
  still needs its room code and password to join.
- Cloudflare says Quick Tunnels are for testing, with no uptime guarantee. For a fixed address that
  stays on without your Mac, see README section 9 (hosting).
