# Security

Dayplanet is meant for one person on one computer. It listens on `127.0.0.1`, checks the `Host` and `Origin` of every request, and serves only its own `app/` folder, plus the folder you give with `--files`.

There is no password: anyone who can use your account on the computer can open the planner. Do not expose the port to a network.

Please report a problem privately, with "Report a vulnerability" on the Security tab of the repository.
