# ADR 0097: Move to this room

Date: 31 December 2026. Status: accepted (the owner was stopped by "You are live in another room").

A forgotten tab in one league kept its owner out of every other one, and the message to "leave that room
first" came without a way to do it. Now the refusal has a button, **Enter here instead**: `room.enter` with
`move: true` takes the account's one live seat for this room, and the other connection is told `seat.moved`
and closed, on whatever server it is. A tab whose seat has gone has **Continue here**.

One live room at a time stays the rule (ADR 0019); without the button nothing moves. Whoever leaves an auction
this way is absent there, as if he had closed the tab. Push the server before the web app: an older server
refuses the new field.

Found on the way: after a dropped connection in a quiet room, with nothing missed, the page stayed on
"Reconnecting" until somebody did something. The client now sends a ping after `room.enter`; answers come in
order, so a pong without a refusal before it means the seat is taken.
