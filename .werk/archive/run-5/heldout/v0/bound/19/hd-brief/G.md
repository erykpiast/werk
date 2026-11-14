### 14.1

Ticket: v0/14

Scenario: A changing request needs the token from the page
Given the person runs `werk serve` in a fresh project
And the server listens on a loopback address
When the person sends a changing request to the test route without the token
Then the server refuses the request
And the state does not change
When the person opens the placeholder page and reads the token from it
And the person sends the same changing request with that token
Then the request succeeds
And the server log shows no line that contains the token

### 14.2

Ticket: v0/14

Scenario: A request from another host is refused
Given the person runs `werk serve` and the server listens on loopback only
And the person has read the token from the placeholder page
When a request arrives with the token and with a Host that is not a loopback name
Then the server refuses the request
When a request arrives with the token and with the Host `localhost`
Then the request succeeds

### 14.3

Ticket: v0/14

Scenario: A route that throws does not stop the server
Given the person runs `werk serve` and has read the token from the page
When the person sends a request to a test route that throws an error
Then the server answers with a server error
When the person sends the next valid changing request with the token
Then the request succeeds
And the server runs in the same process on the same port

### 14.4

Ticket: v0/14

Scenario: An edit to a route handler changes the answer without a restart
Given the person runs `werk serve` from a copy of the source
And the person sees the answer of a test route
And the person notes the port and the process of the server
When the person edits the handler of that route in the copy and saves the file
And the person waits for the reload
And the person asks the same route again
Then the answer shows the edit
And the server uses the same port and the same process
And the log says that the server reuses the live server
And only one server listens

### 14.5

Ticket: v0/14

Scenario: The server stops within one second when its parent is killed
Given the person runs `werk serve`
And the page loads on the server port
When the person kills the `werk serve` parent process
Then the server child stops within one second
And the port no longer accepts connections
And the person can run `werk serve` again on the same project

### 15.1

Ticket: v0/15

Scenario: A second start adds its folder to the running server
Given werk serves the folder "alpha" on this machine
And the browser opener setting points at a program that records what it opens
And a second git repository "beta" exists with no map
When I run `werk serve` in "beta"
Then the second start exits without starting a second server
And the project list of the running server shows "alpha" and "beta"
And the recorded browser open is the address of the project "beta" on the port of the running server
And the project "beta" opens with an empty map that has the cards `what` and `how`

### 15.2

Ticket: v0/15

Scenario: A project held by another live server is listed but does not open
Given a different live werk server holds the project lock of the folder "gamma"
And "gamma" is on my project list
When I start werk in a different folder "alpha"
Then the project list shows "alpha" as open
And the project list shows "gamma" as locked
When I try to open the project "gamma"
Then it does not open
And I see the port and process id of the server that holds it

### 15.3

Ticket: v0/15

Scenario: Projects with the same folder name get distinct names, and addresses carry the name
Given I add the folder "/work/api" to my project list
And I add the folder "/home/me/api" to my project list
When I look at the project list
Then the first project is named "api"
And the later project is named "api (me)"
When I open the later project
Then the address of the page contains the encoded name "api (me)"
And a reload of that page opens the same project
When I request a page or data for the project name "nothing-here"
Then the server refuses the request
And the project list address still answers

### 15.4

Ticket: v0/15

Scenario: A project list file that does not parse stops the start and stays unchanged
Given my per-user project list file contains text that is not a valid list
And I know its exact content
When I run `werk serve` in a git repository
Then the start fails with an error that names the list file
And no server is running
And the content of the project list file is the same as before

### 15.5

Ticket: v0/15

Scenario: In dev mode the werk checkout is first, never stored and cannot be removed
Given my stored project list holds only the folder "alpha"
When I start werk in dev mode from the werk checkout
Then the project list shows the werk checkout first with its plain folder name
And "alpha" is second
And the stored project list file still holds only "alpha"
When I try to remove the werk checkout from the list
Then the removal is refused
And the werk checkout stays first on the list
When I stop werk and start it again outside dev mode
Then the werk checkout is not on the project list

Notes for the binder of group G (14.x server, 15.x project list): read `src/server/*`, `src/cli/verbs/serve.ts`, `src/projects/*`, `tests/serve.test.ts`, `Makefile` (`make dev`, `WERK_DEV`). The "test route" of 14.x: look for the routes the server has for testing (the step says "the test route"; if the product has none, check `src/server/handler.ts` and `tests/support/app-copy.ts` for how product tests add one into a COPY of the source, e.g. 14.4 "from a copy of the source": copy the checkout (with `node_modules`, without `.git` and `.werk-heldout`; run `git init` in the copy), add the test route in the copy). Always pass `--port 0` where the product allows, set a fresh `WERK_USER_DIR`, and set the browser opener setting so no real browser opens (read how `WERK_OPEN`-style settings work in `src/cli/verbs/serve.ts`). Always kill the whole process tree of a server you start (the server runs as a child of a parent process). The "dev mode" in 15.5 means the dev setting the product reads (`WERK_DEV`); the "werk checkout" is this checkout. Folders like "/work/api" in 15.3 are only paths: make real temp folders with the right last names (`<tmp>/work/api`, `<tmp>/home/me/api`; each a git repository) and check the name rules in `src/projects/names.ts`.
