# PL-213: Connect Mobbin from inside Playout

Enhancement
Category: New features
Parent: PL-196
Serves: Better tools
Changes: Brief/refactor access card

## Desired behavior

Found 2026-12-05 while building PL-196 on the Windows desktop. Refactor UI/UX checks Playout's own Mobbin connection, read from the OS credential store as "Playout Mobbin", but Playout cannot make that connection yet: Connect Mobbin only opens Mobbin's integration page, so a subscriber like Lane gets "no access" and has no way to fix it from Playout.

Connect Mobbin starts Mobbin's official OAuth sign-in for the MCP server (https://api.mobbin.com/mcp, discovery at /.well-known/oauth-protected-resource/mcp) in the person's own browser, with PKCE and a loopback redirect to the local Playout. The person signs in on Mobbin; Playout never sees their password. The token (and its refresh token) go straight into the OS credential store under "Playout Mobbin", never into a file, a prompt, a command line or a log. Playout then rechecks access by itself. Disconnect removes the stored token. Expired tokens are refreshed before a check.

```gherkin
Scenario: Connect from the access card
  Given Playout has no Mobbin connection
  When I choose Connect Mobbin and sign in on Mobbin
  Then the card says Mobbin is connected and research starts with Mobbin flows
```

## Desired user experience and UI

On the access card (PL-196), Connect Mobbin opens Mobbin's sign-in in a new tab and the card says "Waiting for Mobbin sign-in". When the person comes back, the card turns into "Mobbin: connected" and research starts. Settings shows "Mobbin: connected as <account>" with Disconnect. See wireframe.html.

## Definition of done

```gherkin
Scenario: Connect from the access card
  Given Playout has no Mobbin connection
  When I choose Connect Mobbin and sign in on Mobbin
  Then the card says Mobbin is connected and research starts with Mobbin flows

Scenario: The token stays in the credential store
  When Playout connects to Mobbin
  Then the token is only in the OS credential store and in no project file, prompt or log

Scenario: Disconnect
  Given Mobbin is connected
  When I choose Disconnect in Settings
  Then the stored token is removed and the next check says Mobbin is not connected
```
