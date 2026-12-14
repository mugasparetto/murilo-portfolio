"use client";

import {
  CSSProperties,
  FocusEvent,
  FormEvent,
  MouseEvent,
  ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useLenis } from "lenis/react";

import { goToSection } from "@/app/components/sections";
import {
  type Echo,
  TitleBlockSvg,
  blockFill,
  useBlockLayout,
  useHeroInkWidth,
} from "@/slices/Hero/scene/Name";
import { setWashTyping } from "@/slices/Works/scene/washCalm";
import { ArrowUpRight, Fly, Roll } from "@/slices/Works/scene/WorksPosters";

import {
  CONTACT_LIMITS,
  readContactFields,
  validateContact,
  type ContactErrors,
  type ContactField,
} from "../validate";
import {
  publishBadgeSlot,
  publishBandSlot,
  publishCalmForm,
  publishCalmInfo,
  publishCutSlot,
  publishFigureSlot,
  pointAtVisitor,
} from "./contactSlots";
import { useContactArrival } from "./arrival";

/**
 * The contact section's composition: everything in it that is DOM, and the
 * boxes it keeps for what is not.
 *
 * The finale: the wash the tunnel ends in floods the whole section (it is the
 * Works scene's, behind), lightened and calmed behind the copy, which is set
 * on it in black, and everything else stays black and white.
 *
 * - top right, "GET IN TOUCH": the hero name's block, solid caps and the
 *   stroked echoes (`TitleBlockSvg`, its own `TITLE_ECHOES`), in black;
 * - bottom left, the contact's human, breathing and now and then waving, and
 *   the hero's circular "available for new projects" beside him. Both are
 *   canvas, drawn by ./ContactScene; this component only keeps their boxes
 *   (./contactSlots);
 * - under the title, the intro and under it the form, three fields;
 * - right of them, the direct route (the email, the socials), and the footer
 *   at the bottom.
 *
 * From `lg` up it is the design frame (1916 × 942, near enough the About
 * section's 1906 × 947) fitted inside the screen and standing on its foot, and
 * every figure is the frame's own, in `--u`: one pixel of it. The figure is
 * cut off at the thighs by the bottom of the screen. Below `lg` the blocks
 * stack: title, intro, form, email and socials, the ring, footer, and last the
 * figure, framed the same, cut off sharp by the section's foot.
 *
 * ── Showing ────────────────────────────────────────────────────────────────
 *
 * The section is laid over the Works section's last screen (see ../index), so
 * it is in place, top to the top of the screen, on the frame the water closes
 * over. It fades in and out with that water, and its pieces come in one after
 * another as it arrives: see ./arrival, which the `data-enter` tags below are
 * for. See `.contact-stage` in globals.css, and ./ContactScene for the canvas
 * half, which goes on the same values.
 */

/** The `lg` breakpoint, as the `lg:` classes have it. */
const LG_QUERY = "(min-width: 64.5625rem)";

/**
 * An element's top in the page's layout, transforms left out: the entrance
 * (./arrival) moves the blocks the heading alignment measures, and a
 * measurement taken mid-entrance would keep the offset for good.
 */
function layoutTop(el: HTMLElement) {
  let y = 0;
  for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement) {
    y += n.offsetTop;
  }
  return y;
}

/**
 * Below `lg`, the ring's words as a band running right to left, edge to edge
 * (it steps out of the stage's inset). Only the box: ./ContactScene draws the
 * band in it, as it draws the ring from `lg` up. A CSS marquee was tried, and
 * iOS Safari showed it cut off and jumping (it paints a wide moving layer in
 * tiles on the main thread, which the scene keeps busy).
 */
function AvailableBand() {
  return (
    <div
      ref={publishBandSlot}
      className="pointer-events-none -mx-(--block-inset) h-[clamp(28px,9vw,52px)] shrink-0 lg:hidden"
    >
      <p className="sr-only">Available for new projects</p>
    </div>
  );
}

/**
 * From `lg` up, the share of a screen's spare height (over the design's
 * 1906 × 947) the title and the copy come down by: see the frame in the
 * markup. All of it would stand them on the foot with the figure, as the
 * design frame does, and leave the sky empty on a squarer screen; none would
 * leave them at the top with the figure far below.
 */
const DROP = 0.25;

/**
 * On a squarish screen (`squarish`, 3:2 or squarer: an iPad in landscape), the
 * share of the spare height the figure comes up by, at its size, so it
 * doesn't stand far below the copy under an empty sky: more of his legs show.
 * Elsewhere the spare is small and he stays on the foot.
 */
const FIG_LIFT = 0.45;

/** The section's title, in the hero name's block. */
const TITLE = ["GET IN TOUCH"];

/**
 * The title below `md`, where the hero name stacks too: two lines flush left,
 * no echoes, set at the hero name's own size (see the markup), so the two titles a phone
 * sees read as one face at one size.
 */
const TITLE_STACKED = ["GET IN", "TOUCH"];

/**
 * The stroked echoes under the title, top to bottom: add, drop or reorder
 * rows freely. All in cap heights (the caps' own height is 1):
 *
 * - `gap`: the echo's baseline below the title's baseline. Measured from the
 *   title each time, not from the echo above, so 0.92 → 1.54 is a 0.62 step;
 * - `reveal`: how much of the caps shows, up from the echo's baseline (1 is
 *   the whole letter). Keep it off 0.5, where the cut lands on the crossbars
 *   of E/T/H and the echo reads as a row of hairlines;
 * - `stroke`: outline width, the hero's 0.028 when left out;
 * - `opacity`: 1 when left out.
 *
 * Starts as the hero's three (`ECHOES` in Hero/scene/Name). The block, and so
 * the svg, ends at the lowest echo's baseline. Below `md` there are none
 * (`TITLE_STACKED`); from `md` to `lg` the intro follows
 * it down. From `lg` up the intro and the form sit at a fixed 330u, so a
 * deeper trail runs into them.
 */
const TITLE_ECHOES: Echo[] = [
  { gap: 0.82, reveal: 0.65 },
  { gap: 1.4, reveal: 0.4 },
  { gap: 1.84, reveal: 0.2 },
];

/** Where to write. Shown and linked as it is. */
const EMAIL = "mu.gasparetto@gmail.com";

/** The intros' type: the form column's and the email column's. */
const INTRO = "text-[max(16px,calc(18*var(--u)))] leading-[1.35] text-black";

/** The labels: small tracked caps, in black, matching the About section's. */
const LABEL =
  "text-[max(11px,calc(14*var(--u)))] leading-[1.2] tracking-[0.1em] uppercase text-black";

/** The quiet sentence under a block or beside the button. */
const NOTE = "text-[max(12px,calc(14*var(--u)))] leading-[1.4]";

/** A field's own type: 16px at least, or iOS zooms the page on focus. */
const INPUT =
  "mt-[calc(6*var(--u))] block w-full min-w-0 rounded-none border-0 border-b border-black/55 bg-transparent py-[calc(10*var(--u))] text-[max(16px,calc(17*var(--u)))] leading-[1.4] text-black caret-black outline-none transition-[border-color,box-shadow] duration-300 focus:border-black focus:shadow-[inset_0_-1.5px_0_#000] [&:not(:placeholder-shown)]:border-black aria-invalid:border-b-2 aria-invalid:border-dashed aria-invalid:border-black aria-invalid:shadow-none";

/* --------------------------------------------------------------------------
   Icons — drawn as the Works posters' are: square ends, view boxes close to
   the ink
   -------------------------------------------------------------------------- */

function ArrowRight({ className }: { className?: string }) {
  return (
    <svg
      viewBox="3 3 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.25}
      strokeLinecap="square"
      className={className}
    >
      <path d="M5 12H18" />
      <path d="M13 7L18 12L13 17" />
    </svg>
  );
}

/** the send button's icon while it sends: a faint ring and a quarter of it lit */
function Spinner({ className }: { className?: string }) {
  return (
    <svg
      viewBox="3 3 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.25}
      strokeLinecap="square"
      className={className}
    >
      <circle cx="12" cy="12" r="7.5" opacity={0.2} />
      <path d="M12 4.5A7.5 7.5 0 0 1 19.5 12" />
    </svg>
  );
}

function ArrowUp({ className }: { className?: string }) {
  return (
    <svg
      viewBox="3 3 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.25}
      strokeLinecap="square"
      className={className}
    >
      <path d="M12 19V6" />
      <path d="M7 11L12 6L17 11" />
    </svg>
  );
}

function LinkIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0.5 0.5 23 23"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.25}
      strokeLinecap="square"
      className={className}
    >
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="3 3 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.25}
      strokeLinecap="square"
      className={className}
    >
      <path d="M5.5 12.5L10 17L18.5 7.5" />
    </svg>
  );
}

/* --------------------------------------------------------------------------
   The direct route
   -------------------------------------------------------------------------- */

/** How long the copy button says "Copied!" before it goes back, in ms. */
const COPIED_FOR = 2000;

/**
 * Puts the text on the clipboard. The async API needs a secure context (not a
 * phone on the dev server's LAN address), so there is the old route too.
 */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

/**
 * The button beside the email that copies it: a link icon with "Copy email"
 * over it on hover or keyboard focus. Clicked, the icon turns to a check and
 * the tip to "Copied!", shown whether hovered or not (a tap has no hover), for
 * {@link COPIED_FOR}, then both go back.
 */
function CopyEmail({ email }: { email: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onClick = async () => {
    if (!(await copyText(email))) return;
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), COPIED_FOR);
  };

  const icon =
    "col-start-1 row-start-1 size-[0.7em] transition-[opacity,scale] duration-300 motion-reduce:transition-none";

  return (
    <>
      <button
        type="button"
        onClick={onClick}
        aria-label={copied ? "Email copied" : "Copy email"}
        data-copied={copied || undefined}
        className="group/copy relative -m-[0.25em] grid cursor-pointer place-items-center p-[0.25em] text-[max(19px,calc(30*var(--u)))] leading-none text-black outline-black focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <LinkIcon
          className={`${icon} ${copied ? "scale-50 opacity-0" : "scale-100 opacity-100"}`}
        />
        <CheckIcon
          className={`${icon} ${copied ? "scale-100 opacity-100" : "scale-50 opacity-0"}`}
        />

        {/* the tip, over the icon; its tail is a turned square under it */}
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-[calc(100%+0.35em)] left-1/2 -translate-x-1/2 translate-y-1 bg-black px-[0.75em] py-[0.55em] text-[max(11px,calc(13*var(--u)))] leading-none tracking-[0.1em] whitespace-nowrap text-white uppercase opacity-0 transition-[opacity,translate] duration-200 group-hover/copy:translate-y-0 group-hover/copy:opacity-100 group-focus-visible/copy:translate-y-0 group-focus-visible/copy:opacity-100 group-data-copied/copy:translate-y-0 group-data-copied/copy:opacity-100 after:absolute after:top-full after:left-1/2 after:size-[0.6em] after:-translate-x-1/2 after:-translate-y-1/2 after:rotate-45 after:bg-black after:content-[''] motion-reduce:transition-none"
        >
          {copied ? "Copied!" : "Copy email"}
        </span>
      </button>

      {/* said once, as it happens; out of the button, where a reader hears it */}
      <span role="status" className="sr-only">
        {copied ? "Email copied to the clipboard" : ""}
      </span>
    </>
  );
}

/** A link out, its arrow rolling up and away on hover like the posters'. */
function OutLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="fly-button group/button inline-flex items-center gap-[0.4em] border-b border-transparent pb-[0.1em] text-[max(15px,calc(20*var(--u)))] leading-[1.2] text-black transition-colors duration-300 outline-black hover:border-black focus-visible:outline-2 focus-visible:outline-offset-4"
    >
      {children}
      <Fly dir={[1, -1]} icon={ArrowUpRight} size="size-[0.6em]" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

/* --------------------------------------------------------------------------
   The form
   -------------------------------------------------------------------------- */

type FieldProps = {
  name: ContactField;
  label: string;
  error?: string;
  onBlur: (name: ContactField) => void;
  onEdit: (name: ContactField) => void;
} & (
  | { multiline: true; type?: never; autoComplete?: never }
  | { multiline?: false; type: "text" | "email"; autoComplete: string }
);

/**
 * The tallest the message grows before it scrolls: six lines in the column,
 * three from `lg` up, where the form stands over the footer and has to stay
 * one screen.
 */
const MESSAGE_MAX =
  "max-h-[calc(6lh+20*var(--u)+2px)] lg:max-h-[calc(3lh+20*var(--u)+2px)]";

/**
 * One field: its label in the page's caps over a ruled line. Focus darkens the
 * rule and draws the eyebrow's dash in front of the label; a filled field
 * keeps the dark rule; a wrong one dashes it, with what is wrong underneath.
 * That line is laid in the field's own bottom margin rather than in the flow,
 * so a complaint never moves the form under it (from `lg` up, into the
 * footer).
 *
 * The placeholder is a single space, there only so `:placeholder-shown` can
 * say whether the field is empty.
 */
function Field({ name, label, error, onBlur, onEdit, ...input }: FieldProps) {
  const id = useId();
  const errorId = `${id}-error`;

  // the message grows with what is written, up to its max-height (see
  // MESSAGE_MAX), then scrolls. Border-box, so the borders go on top of the
  // scroll height, which already counts the padding.
  //
  // Only then does it keep the wheel and the finger from Lenis
  // (`data-lenis-prevent`), so it can scroll itself. Before that it has
  // nothing to scroll, and a gesture starting on it is the page's like any
  // other: kept from Lenis, a drag there scrolled the page natively, with the
  // browser's own momentum and the canvas a frame behind the copy, unlike a
  // drag anywhere else in the section.
  const grow = (el: HTMLTextAreaElement) => {
    el.style.height = "auto";
    const cs = getComputedStyle(el);
    const max = parseFloat(cs.maxHeight) || Infinity;
    const want =
      el.scrollHeight +
      parseFloat(cs.borderTopWidth) +
      parseFloat(cs.borderBottomWidth);
    const full = want > max;
    el.style.height = `${Math.min(want, max)}px`;
    el.style.overflowY = full ? "auto" : "hidden";
    el.toggleAttribute("data-lenis-prevent", full);
  };

  const shared = {
    id,
    name,
    placeholder: " ",
    maxLength: CONTACT_LIMITS[name],
    required: true,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": errorId,
    onBlur: () => onBlur(name),
  };

  return (
    <div
      data-enter-field=""
      className="group/field relative mb-[max(38px,calc(42*var(--u)))]"
    >
      <label
        data-align={name}
        htmlFor={id}
        className={`flex items-center ${LABEL} before:h-px before:w-0 before:bg-black before:transition-[width,margin] before:duration-300 before:content-[''] group-focus-within/field:before:mr-[10px] group-focus-within/field:before:w-[18px] motion-reduce:before:transition-none`}
      >
        {label}
      </label>

      {input.multiline ? (
        <textarea
          {...shared}
          rows={2}
          onInput={(e) => {
            grow(e.currentTarget);
            onEdit(name);
          }}
          className={`${INPUT} ${MESSAGE_MAX} contact-field resize-none overflow-hidden`}
        />
      ) : (
        <input
          {...shared}
          type={input.type}
          autoComplete={input.autoComplete}
          inputMode={input.type === "email" ? "email" : undefined}
          spellCheck={input.type === "email" ? false : undefined}
          onInput={() => onEdit(name)}
          className={`${INPUT} contact-field`}
        />
      )}

      <p
        id={errorId}
        aria-live="polite"
        className={`${NOTE} absolute top-full right-0 left-0 mt-[max(4px,calc(6*var(--u)))] items-center gap-[0.6em] text-black ${error ? "flex" : "hidden"}`}
      >
        <span
          aria-hidden
          className="grid size-[1.35em] shrink-0 place-items-center rounded-full bg-black text-[0.8em] leading-none text-white"
        >
          !
        </span>
        {error}
      </p>
    </div>
  );
}

type Status = "idle" | "sending" | "sent" | "failed";

const FIELDS: ContactField[] = ["name", "email", "message"];

/**
 * The form: three fields. A field is checked once it has been left with
 * something in it (or left empty after that), and again as it is edited
 * while it is wrong; all of them on send, with focus taken to the first wrong
 * one. The rules are the route's own (../validate).
 *
 * Sent, it gives way to a thank-you in its place, and the figure points.
 * Failed, it says so under the button, with the address to write to instead.
 */
function ContactForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const thanksRef = useRef<HTMLParagraphElement>(null);
  const touched = useRef(new Set<ContactField>());
  const [errors, setErrors] = useState<ContactErrors>({});
  const [status, setStatus] = useState<Status>("idle");
  const [sender, setSender] = useState("");

  const read = () =>
    readContactFields(
      formRef.current ? Object.fromEntries(new FormData(formRef.current)) : {},
    );

  const show = (name: ContactField) =>
    setErrors((prev) => {
      const next = validateContact(read())[name];
      if (prev[name] === next) return prev;
      const out = { ...prev };
      if (next) out[name] = next;
      else delete out[name];
      return out;
    });

  const onBlur = (name: ContactField) => {
    if (read()[name] || touched.current.has(name)) {
      touched.current.add(name);
      show(name);
    }
  };

  const onEdit = (name: ContactField) => {
    if (errors[name]) show(name);
    setStatus((prev) => (prev === "failed" ? "idle" : prev));
  };

  // the wash slows while a field has focus, and picks up again once focus has
  // left the form altogether
  const onFocus = () => setWashTyping(true);
  const onBlurForm = (e: FocusEvent<HTMLFormElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setWashTyping(false);
    }
  };
  useEffect(() => () => setWashTyping(false), []);

  useEffect(() => {
    if (status === "sent") thanksRef.current?.focus();
  }, [status]);

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (status === "sending") return;

    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    const fields = readContactFields(data);
    const found = validateContact(fields);

    FIELDS.forEach((k) => touched.current.add(k));
    setErrors(found);

    const first = FIELDS.find((k) => found[k]);
    if (first) {
      form.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }

    setStatus("sending");

    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // the honeypot goes too: the route drops a message that filled it in
        body: JSON.stringify({ ...fields, company: data.company ?? "" }),
      });

      if (res.ok) {
        setSender(fields.name.split(/\s+/)[0] ?? "");
        setStatus("sent");
        setWashTyping(false);
        pointAtVisitor();
        return;
      }

      if (res.status === 422) {
        const body = (await res.json().catch(() => null)) as {
          errors?: ContactErrors;
        } | null;
        if (body?.errors) {
          setErrors(body.errors);
          setStatus("idle");
          return;
        }
      }

      setStatus("failed");
    } catch {
      setStatus("failed");
    }
  };

  const again = () => {
    touched.current.clear();
    setErrors({});
    setStatus("idle");
    // the form is back on the next render; its first field takes focus then
    requestAnimationFrame(() =>
      formRef.current?.querySelector<HTMLElement>('[name="name"]')?.focus(),
    );
  };

  if (status === "sent") {
    return (
      <div>
        <h3
          className={`flex items-center gap-[max(8px,calc(12*var(--u)))] ${LABEL}`}
        >
          <span
            aria-hidden
            className="h-px w-[max(24px,calc(40*var(--u)))] shrink-0 bg-black"
          />
          <span>Message sent</span>
        </h3>
        <p
          ref={thanksRef}
          tabIndex={-1}
          className="mt-[calc(28*var(--u))] font-display text-[max(26px,calc(46*var(--u)))] leading-none break-words text-black uppercase outline-none"
        >
          {sender ? `Thanks, ${sender}!` : "Thanks!"}
        </p>
        <p
          className={`mt-[calc(18*var(--u))] max-w-[34ch] text-[max(15px,calc(19*var(--u)))] leading-[1.45] text-black`}
        >
          Your message is on its way. I usually reply within 1–2 working days.
        </p>
        <button
          type="button"
          onClick={again}
          className={`mt-[calc(26*var(--u))] cursor-pointer border-b border-black pb-1 ${LABEL} outline-black focus-visible:outline-2 focus-visible:outline-offset-4`}
        >
          Send another message
        </button>
      </div>
    );
  }

  const sending = status === "sending";

  return (
    <>
      <form
        ref={formRef}
        data-enter="form"
        noValidate
        onSubmit={onSubmit}
        onFocus={onFocus}
        onBlur={onBlurForm}
        aria-labelledby="contact-form-title"
        className="mt-[calc(12*var(--u))]"
      >
        <Field
          name="name"
          label="Your name"
          type="text"
          autoComplete="name"
          error={errors.name}
          onBlur={onBlur}
          onEdit={onEdit}
        />
        <Field
          name="email"
          label="Your email"
          type="email"
          autoComplete="email"
          error={errors.email}
          onBlur={onBlur}
          onEdit={onEdit}
        />
        <Field
          name="message"
          label="Your message"
          multiline
          error={errors.message}
          onBlur={onBlur}
          onEdit={onEdit}
        />

        {/* spam honeypot: out of sight and out of the tab order */}
        <div
          aria-hidden
          className="absolute -left-[9999px] size-px overflow-hidden"
        >
          <label>
            Leave this empty
            <input name="company" tabIndex={-1} autoComplete="off" />
          </label>
        </div>

        <div
          data-enter-send=""
          className="mt-[calc(8*var(--u))] flex flex-wrap items-center gap-x-[calc(22*var(--u))] gap-y-3"
        >
          {/* the Works buttons' shape (WorksPosters' BUTTON): a bordered,
              barely rounded box, at this form's sizes. While it sends it
              stops looking pressable: no fill, a faint border, no hover
              rolls (the classes that drive them are dropped), and a
              spinner in the arrow's place. */}
          <button
            type="submit"
            disabled={sending}
            aria-busy={sending || undefined}
            className={`inline-flex items-center justify-between gap-[max(20px,calc(30*var(--u)))] rounded-xs border py-[max(12px,calc(16*var(--u)))] pr-[max(18px,calc(24*var(--u)))] pl-[max(16px,calc(22*var(--u)))] text-[max(12px,calc(15*var(--u)))] leading-none tracking-[0.15em] whitespace-nowrap uppercase outline-black transition-[background-color,border-color,color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 ${
              sending
                ? "cursor-progress border-black/30 bg-transparent text-black/60"
                : "fly-button group/button cursor-pointer border-black bg-black text-white"
            }`}
          >
            <Roll>{sending ? "Sending" : "Send message"}</Roll>
            {sending ? (
              <span aria-hidden className="grid size-[1.1em]">
                <Spinner className="size-full animate-spin [animation-duration:0.9s]" />
              </span>
            ) : (
              <Fly dir={[1, 0]} icon={ArrowRight} size="size-[1.1em]" />
            )}
          </button>

          {/* A failure takes the note's place beside the button, so it is
              seen where the visitor is looking and the form keeps its
              height. The address is in the column to the left too. */}
          {status === "failed" ? (
            <p role="alert" className={`${NOTE} min-w-0 flex-1 text-black`}>
              That didn’t go through. Please try again, or{" "}
              <a
                href={`mailto:${EMAIL}`}
                className="underline underline-offset-2 outline-black focus-visible:outline-2"
              >
                email me
              </a>
              .
            </p>
          ) : (
            <p className={`${NOTE} min-w-0 flex-1 text-black/72`}>
              I’ll only use your details to reply.
            </p>
          )}
        </div>
      </form>
    </>
  );
}

/* --------------------------------------------------------------------------
   The composition
   -------------------------------------------------------------------------- */

type Props = {
  /** the sentence that opens the form column, from Prismic */
  paragraph: string;
  /** the sentence that opens the email column (the direct route), from Prismic */
  secondParagraph: string;
  /**
   * the socials, from Prismic, in its order; ones without a label or an
   * address already left out (../index.tsx)
   */
  socials: { label: string; href: string }[];
  /** whether it is laid over the Works section, and so comes in with its water */
  underWorks: boolean;
};

export default function ContactContent({
  paragraph,
  secondParagraph,
  socials,
  underWorks,
}: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const title = useBlockLayout(TITLE, TITLE_ECHOES);
  const stacked = useBlockLayout(TITLE_STACKED, []);
  const heroInkW = useHeroInkWidth();
  const lenis = useLenis();

  // Showing, both ways, and the entrance: see the header.
  useContactArrival(stageRef, {
    underWorks,
    ready: title !== null && stacked !== null,
  });

  // From `lg` up the email column's headings line up with the form's labels:
  // "Email" with "Your name", "Socials" with "Your email". The columns space
  // their blocks differently (the form's are a field's height apart), so the
  // two margins are measured and written straight onto the elements. Below
  // `lg`, or with the form gone (sent), they are cleared and the classes'
  // own gaps come back.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const pick = (key: string) =>
      stage.querySelector<HTMLElement>(`[data-align="${key}"]`);

    const intro = pick("direct-intro");
    const head = pick("email-head");
    const row = pick("email-row");
    const formCol = pick("form-col");
    if (!intro || !head || !row || !formCol) return;

    const wide = window.matchMedia(LG_QUERY);
    const bottom = (el: HTMLElement) => layoutTop(el) + el.offsetHeight;

    const align = () => {
      const socials = pick("socials");
      const name = pick("name");
      const email = pick("email");
      if (!wide.matches || !name || !email) {
        head.style.marginTop = "";
        if (socials) socials.style.marginTop = "";
        return;
      }
      // set one, then read where the next starts: each margin only moves
      // what is under it, so nothing measured here moves after it is read.
      // In layout terms (see layoutTop): the entrance may be moving any of
      // these.
      const nameTop = layoutTop(name);
      const emailTop = layoutTop(email);
      head.style.marginTop = `${Math.max(0, nameTop - bottom(intro))}px`;
      if (socials) {
        socials.style.marginTop = `${Math.max(0, emailTop - bottom(row))}px`;
      }
    };

    let pending = 0;
    const schedule = () => {
      if (!pending)
        pending = requestAnimationFrame(() => {
          pending = 0;
          align();
        });
    };

    align();
    const ro = new ResizeObserver(schedule);
    [formCol, intro, row].forEach((el) => ro.observe(el));
    wide.addEventListener("change", schedule);
    document.fonts?.ready.then(schedule);

    return () => {
      cancelAnimationFrame(pending);
      ro.disconnect();
      wide.removeEventListener("change", schedule);
    };
  }, []);

  const toTop = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    goToSection(lenis, "#");
  };

  return (
    <div
      ref={stageRef}
      // Below `lg` a padded column. From `lg` up one screen, clipped, so the
      // figure's box can run on past its foot without growing the page.
      className="contact-stage relative flex flex-col gap-9 px-(--block-inset) pt-12 [--u:0.75px] lg:block lg:h-screen lg:overflow-clip lg:p-0"
    >
      {/* The design frame from `lg` up: the screen's height, no wider than
          the design's shape, centred; `--u` is one pixel of the design
          fitted inside it. A screen taller than the design has height to
          spare (`100cqh - 947u`): the figure and the ring stand on the
          bottom edge all the same, and the title and the copy hung from the
          top come down a share of it (`--drop`, {@link DROP}), so the
          composition doesn't sink to the foot with an empty sky over it, nor
          run its copy into the nav. Below `lg` the frame steps aside and its
          children are the column's. */}
      <div
        className="contents lg:absolute lg:inset-0 lg:mx-auto lg:block lg:w-[min(100%,calc(100vh*1906/947))] lg:[container-type:size] lg:[--drop:calc((100cqh-947*var(--u))*var(--drop-share))] lg:[--u:min(calc(100cqw/1906),calc(100cqh/947))] squarish:[--lift:calc((100cqh-947*var(--u))*var(--lift-share))]"
        style={
          { "--drop-share": DROP, "--lift-share": FIG_LIFT } as CSSProperties
        }
      >
        {/* — the title, top right --------------------------------------- */}
        <div
          aria-hidden
          data-enter="title"
          className="w-full shrink-0 lg:absolute lg:top-[calc(48*var(--u)+var(--drop))] lg:left-[calc(690*var(--u))] lg:w-[calc(1095*var(--u))]"
        >
          {title && (
            <TitleBlockSvg
              layout={title}
              lines={TITLE}
              color="#000"
              masked
              className="hidden h-auto w-full overflow-visible md:block"
            />
          )}
          {/* below `md`: stacked, bare, at the hero name's size. The name's
              widest line fills `blockFill` of the screen, so this block, at
              the same size, fills that times its own ink over the name's.
              Full width until the name has been measured. */}
          {stacked && (
            <TitleBlockSvg
              layout={stacked}
              lines={TITLE_STACKED}
              color="#000"
              align="left"
              masked
              className="block h-auto w-full max-w-full overflow-visible md:hidden"
              style={
                heroInkW > 0
                  ? {
                      width: `${(1.2 * blockFill(false) * 100 * stacked.inkW) / heroInkW}vw`,
                    }
                  : undefined
              }
            />
          )}
        </div>

        {/* — the intro and the form, under the title ---------------------- */}
        <div
          ref={publishCalmForm}
          data-calm=""
          data-align="form-col"
          className="pointer-events-auto relative flex w-full max-w-[35rem] flex-col gap-[max(24px,calc(28*var(--u)))] lg:absolute lg:top-[calc(330*var(--u)+var(--drop))] lg:left-[calc(690*var(--u))] lg:w-[calc(500*var(--u))] lg:max-w-none"
        >
          {paragraph && (
            <p data-enter="intro" className={INTRO}>
              {paragraph}
            </p>
          )}

          <ContactForm />
        </div>

        {/* — the direct route, right, and the foot under it: from `lg` up a
            column down to the foot line, the foot pushed to the bottom ---- */}
        <div className="flex w-full flex-col gap-9 lg:absolute lg:top-[calc(330*var(--u)+var(--drop))] lg:bottom-[calc(40*var(--u))] lg:left-[calc(1270*var(--u))] lg:w-[calc(500*var(--u))] lg:gap-[max(20px,calc(28*var(--u)))]">
          <div
            ref={publishCalmInfo}
            data-calm=""
            data-enter="direct"
            className="pointer-events-auto"
          >
            {/* always rendered, even empty: the heading alignment measures it */}
            <p data-align="direct-intro" data-enter-item="" className={INTRO}>
              {secondParagraph}
            </p>

            <h3
              data-align="email-head"
              data-enter-item=""
              className={`${LABEL} mt-[max(32px,calc(54*var(--u)))]`}
            >
              Email
            </h3>
            <div
              data-align="email-row"
              data-enter-item=""
              className="mt-[max(10px,calc(14*var(--u)))] flex flex-wrap items-center gap-x-[calc(18*var(--u))] gap-y-[max(10px,calc(14*var(--u)))]"
            >
              <a
                href={`mailto:${EMAIL}`}
                className="group/email text-[max(19px,calc(30*var(--u)))] leading-[1.15] break-all text-black outline-black focus-visible:outline-2 focus-visible:outline-offset-4"
              >
                {/* The nav's roll: two stacked underlined copies, the first
                  sliding out the bottom as the second drops in from the top.
                  Each copy's bottom padding keeps its underline inside the
                  clip; the wrapper's negative margin gives that space back. */}
                <span className="relative -mb-[0.2em] block overflow-hidden">
                  <span className="block pb-[0.2em] underline decoration-1 underline-offset-[0.2em] transition-transform duration-300 ease-out group-hover/email:translate-y-full group-focus-visible/email:translate-y-full motion-reduce:transition-none">
                    {EMAIL}
                  </span>
                  <span
                    aria-hidden
                    className="absolute inset-0 block -translate-y-full pb-[0.2em] underline decoration-1 underline-offset-[0.2em] transition-transform duration-300 ease-out group-hover/email:translate-y-0 group-focus-visible/email:translate-y-0 motion-reduce:transition-none"
                  >
                    {EMAIL}
                  </span>
                </span>
              </a>
              <CopyEmail email={EMAIL} />
            </div>

            {socials.length > 0 && (
              <div
                data-align="socials"
                className="mt-[max(32px,calc(54*var(--u)))]"
              >
                <h3 data-enter-item="" className={LABEL}>
                  Socials
                </h3>
                <ul className="mt-[max(10px,calc(14*var(--u)))] flex flex-wrap gap-x-[calc(30*var(--u))] gap-y-3 lg:flex-col lg:items-start">
                  {socials.map(({ label, href }) => (
                    <li key={label} data-enter-item="">
                      <OutLink href={href}>{label}</OutLink>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* The foot, and over it the ring's box (./ContactScene draws it)
              from `lg` up, or the band's below. From `lg` up the foot is
              pushed to the bottom and the ring hangs off it, out of the flow:
              the column has no height to spare on a short screen, and in the
              flow the copy above would push the ring, and the foot under it,
              off the bottom. The copy is left-aligned and the ring at the
              right, so they pass. Below `lg` the ring's box is `hidden`, so
              its slot reads null and the ring isn't drawn. On a squarish
              screen the column has height to spare, and the ring hanging off
              the foot ends up far below the socials: there the wrapper steps
              aside and the ring is a flow item, right under them. */}
          <div className="contents lg:relative lg:mt-auto lg:flex lg:flex-col squarish:contents">
            <div
              ref={publishBadgeSlot}
              aria-hidden
              className="pointer-events-none hidden shrink-0 lg:absolute lg:right-[calc(0*var(--u))] lg:bottom-[calc(100%+max(20px,calc(28*var(--u)))+50*var(--u))] lg:block lg:size-[calc(160*var(--u))] squarish:static squarish:-mt-[calc(45*var(--u))] squarish:self-end"
            />

            <AvailableBand />

            <footer
              data-enter="footer"
              className={`pointer-events-auto flex flex-wrap items-center justify-between gap-x-[calc(26*var(--u))] gap-y-3 ${LABEL} lg:justify-end lg:self-end squarish:mt-auto`}
            >
              <p>© {new Date().getFullYear()} Murilo Gasparetto</p>
              <a
                href="#"
                onClick={toTop}
                className="fly-button group/button inline-flex items-center gap-[0.5em] border-b border-black pb-[0.2em] outline-black focus-visible:outline-2 focus-visible:outline-offset-4"
              >
                Back to top
                <Fly dir={[0, -1]} icon={ArrowUp} size="size-[1em]" />
              </a>
            </footer>
          </div>
        </div>

        {/* — the figure, bottom left -------------------------------------- */}
        {/* A box for ./ContactScene, framed as from `lg` up: thighs up, cut
            off at 0.61 of the figure's height (730 of 1190u shows). Below
            `lg` it is the column's last block, standing on the section's
            foot: a hole the figure stands in, sized off `--fig` (the box is
            1.65 of it, its head 0.15 down), the hole 0.9 of it deep, so the
            bottom cuts him off sharp (`cut`) at 0.45 of his height, above
            the hips. The hole clips the box, or its overhang would lengthen
            the page. From `lg` up
            the hole steps aside and the box is the frame's, hung from its
            foot: feet 460u under it, head 730u over, so the screen's edge
            does the cutting; on a squarish screen raised by `--lift`
            ({@link FIG_LIFT}). The ring's box is in the right column, over
            the foot. */}
        <div
          aria-hidden
          data-enter="figure"
          className="pointer-events-none relative h-[calc(var(--fig)*0.9)] w-full [--fig:min(118vw,32rem)] shrink-0 overflow-clip lg:contents"
        >
          <div ref={publishCutSlot} className="absolute inset-0 lg:hidden" />
          <div
            ref={publishFigureSlot}
            className="absolute top-[calc(var(--fig)*0.075)] left-[20%] h-[calc(var(--fig)*1.65)] w-[60%] lg:top-auto lg:bottom-[calc(-460*var(--u))] lg:left-[calc(220*var(--u))] lg:h-[calc(1190*var(--u))] lg:w-[calc(340*var(--u))] squarish:bottom-[calc(-460*var(--u)+var(--lift))]"
          />
        </div>
      </div>
    </div>
  );
}
