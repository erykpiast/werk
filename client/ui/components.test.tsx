import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { isPaletteClass } from "../../scripts/colour-check";
import { Alert } from "./alert";
import { Badge } from "./badge";
import { Button } from "./button";
import { Card } from "./card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { Input } from "./input";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";
import { Skeleton } from "./skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  // Radix reads these from the browser; the test DOM has none.
  const g = globalThis as Record<string, unknown>;
  g.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function render(element: ReactElement) {
  await act(async () => root.render(element));
}

/** Every class token on the page, portals included. */
function classTokens(): string[] {
  const tokens = new Set<string>();
  for (const el of document.body.querySelectorAll("[class]")) {
    for (const token of el.getAttribute("class")?.split(/\s+/) ?? []) if (token) tokens.add(token);
  }
  return [...tokens];
}

function expectOnlyRoles() {
  const tokens = classTokens();
  expect(tokens.length).toBeGreaterThan(0);
  expect(tokens.filter(isPaletteClass)).toEqual([]);
  expect(tokens.filter((token) => /#[0-9a-f]{3,8}\b|rgb\(|hsl\(|oklch\(/i.test(token))).toEqual([]);
  return tokens;
}

test("the button renders and uses only role classes", async () => {
  await render(
    <>
      <Button>Go</Button>
      <Button variant="ghost">Ghost</Button>
      <Button variant="link" size="sm">
        Link
      </Button>
    </>,
  );
  expect(document.body.textContent).toContain("Go");
  expect(expectOnlyRoles()).toContain("bg-accent");
});

test("the input renders and uses only role classes", async () => {
  await render(<Input placeholder="Name" />);
  expect(document.body.querySelector("input")?.getAttribute("placeholder")).toBe("Name");
  expect(expectOnlyRoles()).toContain("bg-surface");
});

test("the select renders its trigger and open list with only role classes", async () => {
  await render(
    <Select defaultValue="b" open>
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="a">Alpha</SelectItem>
        <SelectItem value="b">Beta</SelectItem>
      </SelectContent>
    </Select>,
  );
  expect(document.body.querySelector('[role="combobox"]')).not.toBeNull();
  expect(document.body.querySelectorAll('[role="option"]').length).toBe(2);
  expect(expectOnlyRoles()).toContain("border-border");
});

test("the popover renders its open content with only role classes", async () => {
  await render(
    <Popover open>
      <PopoverTrigger>Open</PopoverTrigger>
      <PopoverContent>Popover text</PopoverContent>
    </Popover>,
  );
  expect(document.body.textContent).toContain("Popover text");
  expectOnlyRoles();
});

test("the tooltip renders its open content with only role classes", async () => {
  await render(
    <TooltipProvider>
      <Tooltip open>
        <TooltipTrigger>Hover</TooltipTrigger>
        <TooltipContent>Tip text</TooltipContent>
      </Tooltip>
    </TooltipProvider>,
  );
  expect(document.body.textContent).toContain("Tip text");
  expectOnlyRoles();
});

test("the dialog renders its open content with only role classes", async () => {
  await render(
    <Dialog open>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Title</DialogTitle>
          <DialogDescription>Description</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button>OK</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>,
  );
  expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
  expect(document.body.textContent).toContain("Description");
  expectOnlyRoles();
});

test("the dropdown menu renders its open items with only role classes", async () => {
  await render(
    <DropdownMenu open>
      <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>Label</DropdownMenuLabel>
        <DropdownMenuItem>One</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem>Two</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
  );
  expect(document.body.querySelectorAll('[role="menuitem"]').length).toBe(2);
  expectOnlyRoles();
});

test("the card, badge, skeleton and alert render and use only role classes", async () => {
  await render(
    <>
      <Card>Card text</Card>
      <Badge>3</Badge>
      <Skeleton className="h-3" />
      <Alert>Alert text</Alert>
    </>,
  );
  expect(document.body.textContent).toContain("Card text");
  expect(document.body.querySelector('[role="alert"]')?.textContent).toBe("Alert text");
  expect(expectOnlyRoles()).toContain("bg-surface-sunken");
});
