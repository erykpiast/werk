// The route entries of the server. A new route is a module of its own and one line here.
import { acceptWrite } from "./accept";
import { boardRead } from "./board-read";
import { chatAnswer } from "./chat-answer";
import { chatClear } from "./chat-clear";
import { chatCommands } from "./chat-commands";
import { chatImageRead, chatImageUpload } from "./chat-image";
import { chatInterrupt } from "./chat-interrupt";
import { chatRead } from "./chat-read";
import { chatSend } from "./chat-send";
import { chatSettings } from "./chat-settings";
import { headerIndexRead } from "./header-index";
import { live } from "./live";
import { page } from "./page";
import { planRead } from "./plan-read";
import { removeWrite } from "./remove";
import type { Route } from "./route";
import { status } from "./status";
import { subtreeBuild } from "./subtree-build";
import { subtreeRead } from "./subtree-read";
import { subtreeRestart, subtreeResume } from "./subtree-run";
import { subtreeStop } from "./subtree-stop";
import { testWrite } from "./test-write";
import { ticketArchive } from "./ticket-archive";
import { ticketRead } from "./ticket-read";
import { ticketStep } from "./ticket-step";
import { ticketTrigger } from "./ticket-trigger";
import { cardRead, homeRead } from "./view-read";

export const routes: Route[] = [
  status,
  live,
  page,
  testWrite,
  acceptWrite,
  removeWrite,
  chatRead,
  chatSend,
  chatImageUpload,
  chatImageRead,
  chatInterrupt,
  chatAnswer,
  chatSettings,
  chatClear,
  chatCommands,
  cardRead,
  homeRead,
  headerIndexRead,
  boardRead,
  ticketRead,
  ticketStep,
  planRead,
  ticketArchive,
  ticketTrigger,
  subtreeResume,
  subtreeRestart,
  subtreeRead,
  subtreeBuild,
  subtreeStop,
];
