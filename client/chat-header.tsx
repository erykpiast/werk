// The chat header row island: the turn state with its stop control, the context pie, and the model
// and effort selectors. See #chat-pane-layout, #chat-stop-hover, #chat-model, #chat-effort,
// #chat-context-pie, #how-ui-text-fits and #how-ui-controls-whole.
import { useEffect, useRef, useState } from "react";
import { CHOICES, type ChatSettings, EFFORTS } from "../server/chat/model";
import { choiceOf, type Pie, requestOf } from "./context-pie";
import { cn } from "./lib/utils";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger } from "./ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip";

export type ChatHeaderProps = {
  /** A turn is running: the dot is the stop control. */
  running: boolean;
  /** The agent works, on a turn or on a background task: the dot pulses. */
  busy: boolean;
  /** A turn is open: the selectors and Clear context wait. */
  open: boolean;
  /** The turn state, as one line of text. */
  state: string;
  dead: boolean;
  settings: ChatSettings;
  pie: Pie;
  popover: boolean;
  onPopover: (open: boolean) => void;
  onInterrupt: () => void;
  onChange: (input: { model?: string; advisor?: string; effort?: string }) => void;
  onClear: () => void;
};

/** What a selector shows when the row is too narrow for its label. */
const MODEL_ICONS: Record<string, string> = { "sonnet-advisor": "S+", opus: "O" };
const EFFORT_ICONS: Record<string, string> = {
  low: "▁",
  medium: "▃",
  high: "▅",
  xhigh: "▆",
  max: "█",
};

// The row is a size container: below 30rem the selectors show an icon, not their label.

function StopIcon() {
  return (
    <svg data-part="stop-icon" viewBox="0 0 8 8" aria-hidden="true" className="size-2.5 fill-fg">
      <rect width="8" height="8" rx="1" />
    </svg>
  );
}

function Picker({
  label,
  part,
  value,
  disabled,
  items,
  icons,
  onValue,
}: {
  label: string;
  part: string;
  value: string;
  disabled: boolean;
  items: readonly { id: string; label: string }[];
  icons: Record<string, string>;
  onValue: (id: string) => void;
}) {
  const shown = items.find((item) => item.id === value)?.label ?? value;
  return (
    <Select value={value} onValueChange={onValue} disabled={disabled}>
      <Tooltip>
        <TooltipTrigger asChild>
          <SelectTrigger
            aria-label={label}
            data-part={part}
            data-value={value}
            className="h-6 w-auto shrink-0 gap-1 px-1.5 text-xs"
          >
            <span className="hidden whitespace-nowrap @[30rem]:inline">{shown}</span>
            <span aria-hidden="true" className="@[30rem]:hidden">
              {icons[value] ?? shown}
            </span>
          </SelectTrigger>
        </TooltipTrigger>
        <TooltipContent>
          {label}: {shown}
        </TooltipContent>
      </Tooltip>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.id} value={item.id}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function ChatHeader(props: ChatHeaderProps) {
  const { running, busy, open, state, dead, settings, pie, popover } = props;
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const target = useRef<HTMLDivElement>(null);
  // The pointer is tracked on the document: a dot that is swapped under a still pointer sends no
  // leave event of its own, so an element-level enter and leave can stick.
  useEffect(() => {
    if (!running) return;
    const track = (event: PointerEvent) =>
      setHover(event.target instanceof Node && !!target.current?.contains(event.target));
    const out = () => setHover(false);
    const leave = (event: PointerEvent) => {
      if (!(event.relatedTarget instanceof Node) || !target.current?.contains(event.relatedTarget))
        setHover(false);
    };
    document.addEventListener("pointerout", leave);
    document.addEventListener("pointermove", track);
    document.addEventListener("pointerover", track);
    document.documentElement.addEventListener("pointerleave", out);
    return () => {
      document.removeEventListener("pointerout", leave);
      document.removeEventListener("pointermove", track);
      document.removeEventListener("pointerover", track);
      document.documentElement.removeEventListener("pointerleave", out);
      setHover(false);
    };
  }, [running]);
  const stopping = running && (hover || focus);
  const dot = (
    <span
      data-part="dot"
      className={cn("inline-block size-2 rounded-full", busy ? "bg-pulse" : "bg-border")}
    />
  );
  return (
    <TooltipProvider delayDuration={300}>
      <div
        data-row="chat-header"
        className="@container flex h-9 min-w-0 shrink-0 items-center gap-2 border-t border-border px-3 text-xs"
      >
        {dead ? (
          <span
            data-part="dead"
            className="shrink-0 rounded bg-mark-stale-bg px-1.5 py-0.5 font-medium text-mark-stale"
          >
            agent exited
          </span>
        ) : null}
        {/* The dot and the state text share one hover target, so the stop icon shows under either. */}
        <div ref={target} className="flex min-w-0 flex-1 items-center gap-2">
          {running ? (
            <button
              type="button"
              data-part="pulse"
              data-mode={stopping ? "stop" : "pulse"}
              aria-label="Stop the turn"
              className={cn(
                "flex size-4 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring",
                !stopping && "animate-pulse",
              )}
              onFocus={() => setFocus(true)}
              onBlur={() => setFocus(false)}
              onClick={props.onInterrupt}
            >
              {stopping ? <StopIcon /> : dot}
            </button>
          ) : (
            <span
              data-part="pulse"
              data-mode={busy ? "pulse" : "still"}
              className={cn(
                "flex size-4 shrink-0 items-center justify-center",
                busy && "animate-pulse",
              )}
            >
              {dot}
            </span>
          )}
          <span data-part="state" title={state} className="min-w-0 flex-1 truncate">
            {state}
          </span>
        </div>
        <Popover open={popover} onOpenChange={props.onPopover}>
          <PopoverTrigger asChild>
            <button
              type="button"
              data-part="context-pie"
              data-color={pie.color}
              data-percent={pie.percent}
              aria-label={`Context ${pie.percent}% full`}
              className="block size-4 shrink-0 rounded-full"
              style={{ background: pie.background }}
            />
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="end"
            data-part="context-popover"
            aria-label="Context"
            className="w-44 space-y-2"
          >
            <p data-part="context-percent">{pie.percent}% of the context is full</p>
            <Button variant="default" size="sm" disabled={open} onClick={props.onClear}>
              Clear context
            </Button>
          </PopoverContent>
        </Popover>
        <Picker
          label="Model"
          part="model"
          value={choiceOf(settings)}
          disabled={open}
          items={CHOICES}
          icons={MODEL_ICONS}
          onValue={(id) => {
            const request = requestOf(id);
            if (request) props.onChange(request);
          }}
        />
        <Picker
          label="Effort"
          part="effort"
          value={settings.effort}
          disabled={open}
          items={EFFORTS}
          icons={EFFORT_ICONS}
          onValue={(id) => props.onChange({ effort: id })}
        />
      </div>
    </TooltipProvider>
  );
}
