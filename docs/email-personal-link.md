# Email template: personal link (D20)

`auth.sh add <name> --email` (or `rotate <name> --email`) prints this email with the name, link and address filled
in, ready to paste into a mail program. The text lives in `linkEmail` in `apps/server/src/auth-cli.ts`; keep both in
step. To write it by hand, replace the parts in [brackets].

---

**Subject: Your personal Battlemap link – please keep this email**

Hello [Name],

Battlemap is now private. Only people with a personal link can open it. This is your personal link:

[link]

**How to start**

1. Open the link on the device that you use for Battlemap (computer, tablet or phone).
2. Battlemap opens. Your device can now get in.
3. From now on, go to [battlemap address] as usual. You do not need the link again on this device.

If you use more than one device, open the link one time on each device.

**When you need the link again**

You will almost never need the link again. You need it only if:

- you use a new device or a different browser,
- you deleted the browser data (cookies) on your device,
- you used a private or incognito window and closed it,
- you did not use Battlemap for more than one year,
- Battlemap shows the message "Battlemap is private".

In these cases, open the link again. Then everything works as before.

**Keep the link safe**

- Keep this email, or save the link in a safe place (for example in your password manager or your notes).
- The link is only for you. Do not give it to other people. A person with your link can get in as you.
- If you lose the link, or another person got it, tell me. I will send you a new link. The old link then stops working.

**Questions?**

If something does not work, reply to this email.

See you at the table!
