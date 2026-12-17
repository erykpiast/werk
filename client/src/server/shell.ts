import { CHAT_WIDTH_KEY, placeKey } from '@werk/headless'

const escapeAttribute = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/**
 * The script that runs in the head before the page draws: on the bare address it goes to the last place of the first
 * view, and on every page it restores the chat width. So a reload never draws the home first and then jumps.
 */
export function bootScript(firstView: string): string {
  const place = JSON.stringify(placeKey(firstView))
  const width = JSON.stringify(CHAT_WIDTH_KEY)
  const home = JSON.stringify(`/${firstView}`)
  return `(function(){try{if(location.pathname==='/'){var p=localStorage.getItem(${place});location.replace(p&&p.charAt(0)==='/'?p:${home});return}var w=parseInt(localStorage.getItem(${width}),10);if(w>0)document.documentElement.style.setProperty('--chat-width',w+'px')}catch(e){}})()`
}

export interface ShellFill {
  token: string
  title: string
  /** The HTML of the page body. */
  app: string
  boot: string
}

/** The page shell with its four holes filled: the server's token, the title, the script for the head and the page body. */
export function fillShell(template: string, fill: ShellFill): string {
  return template
    .replace('/*__WERK_BOOT__*/', () => fill.boot)
    .replace('__WERK_TOKEN__', () => escapeAttribute(fill.token))
    .replace('__WERK_TITLE__', () => escapeAttribute(fill.title))
    .replace('__WERK_APP__', () => fill.app)
}
