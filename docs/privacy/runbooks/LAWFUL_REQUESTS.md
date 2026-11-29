# Lawful orders, information requests and evidence preservation

## Verify first

| Request | Accept only if | Deadline |
| --- | --- | --- |
| Takedown (IT Rules r.3(1)(d)) | Court order, **or** written intimation from the appropriate Government authorised officer not below Joint Secretary (Director where no JS), or a police officer not below DIG specially authorised — identifying the content precisely | Remove within **3 hours** of receipt (G.S.R. 120(E)) |
| Information / assistance (r.3(1)(j)) | Written order from an authorised Government agency for verification of identity or prevention/detection/investigation/prosecution of offences | **72 hours** |
| Preservation | Court order or authorised agency request | Immediately |
| Blocking (IT Act s.69A) / interception (s.69) | Only via the statutory procedure; refer to counsel | Per order |

Verify the sender (call back via an official number, check e-mail domain/letterhead). Never act on informal messages (WhatsApp, social media DMs) alone. Counsel is informed of every order.

## Execute

1. Log it with `select public.log_lawful_order('lawful_order' | 'information_request', '<received at, with timezone>', '<order no.>', true, '<what is ordered>', '<affected user id or null>');` (as a `handle_grievances` user). The function refuses unless you confirm the issuer was verified, and the deadline runs from the **receipt time you enter**, not from when you log it (3 h takedown; 72 h information). Never upload the order document itself.
2. Place a legal hold (`place_legal_hold`) on the affected account(s) with the order reference and an expiry matching the order (renew if needed).
3. Takedown: remove the content via the desk (`remove`). Removed content and associated records are preserved for 180 days.
4. Information: export **only** the data the order specifies. Use SQL as service role in a reviewed session; record what was disclosed, to whom, when, and the order number in the case notes. Do not include other users' data beyond what the order requires.
5. Reply through the official channel; keep a copy of the reply.

## User notice

Tell the affected user about the action unless the order or law prohibits it or it would prejudice an investigation; record the reason if you do not notify.
