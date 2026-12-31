"use client";

import {
  FocusEvent,
  FormEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import { Fly, Roll } from "@/slices/Works/scene/WorksPosters";

import {
  CONTACT_LIMITS,
  readContactFields,
  validateContact,
  type ContactErrors,
  type ContactField,
} from "../validate";

/**
 * The contact form: the three fields, the send button, and the thank-you that
 * takes their place.
 *
 * There are two of it on the page: the contact section's own (./ContactContent)
 * and the one inside the hero's door (../../Hero/scene/DoorForm). The same
 * fields, rules and route; only the arrangement differs, by `layout`. Both are
 * set in black on the same fluid, and both size their type in `--u`, one pixel
 * of whichever frame they are in, so whoever mounts it has to set that. The
 * black is `ink` and the white on it `paper` (globals.css): the section's turn
 * over when its wash goes black (./swap).
 */

/** Where to write. Shown and linked as it is. */
export const EMAIL = "mu.gasparetto@gmail.com";

/** The labels: small tracked caps, in black, matching the About section's. */
export const LABEL =
  "text-[max(11px,calc(14*var(--u)))] leading-[1.2] tracking-[0.1em] uppercase text-ink";

/** The quiet sentence under a block or beside the button. */
const NOTE = "text-[max(12px,calc(14*var(--u)))] leading-[1.4]";

/** A field's own type: 16px at least, or iOS zooms the page on focus. */
const INPUT =
  "mt-[calc(6*var(--u))] block w-full min-w-0 rounded-none border-0 border-b border-ink/55 bg-transparent py-[calc(10*var(--u))] text-[max(16px,calc(17*var(--u)))] leading-[1.4] text-ink caret-ink outline-none transition-[border-color,box-shadow] duration-300 focus:border-ink focus:shadow-[inset_0_-1.5px_0_var(--ink)] [&:not(:placeholder-shown)]:border-ink aria-invalid:border-b-2 aria-invalid:border-dashed aria-invalid:border-ink aria-invalid:shadow-none";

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

/* --------------------------------------------------------------------------
   The form
   -------------------------------------------------------------------------- */

type FieldProps = {
  name: ContactField;
  label: string;
  error?: string;
  onBlur: (name: ContactField) => void;
  onEdit: (name: ContactField) => void;
  /** the field's place in its form: its gap, or its cell */
  className: string;
  /** more for the message's box, over {@link MESSAGE_MAX} */
  boxClassName?: string;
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
function Field({
  name,
  label,
  error,
  onBlur,
  onEdit,
  className,
  boxClassName = "",
  ...input
}: FieldProps) {
  const id = useId();
  const errorId = `${id}-error`;

  // the message grows with what is written, up to its max-height (see
  // MESSAGE_MAX), then scrolls. Border-box, so the borders go on top of the
  // scroll height, which already counts the padding. The stylesheet has the
  // last word on how tall that is (the door's wide layout gives it a fixed
  // height), so whether it all fits is read off the box that came out.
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
    const want =
      el.scrollHeight +
      parseFloat(cs.borderTopWidth) +
      parseFloat(cs.borderBottomWidth);
    el.style.height = `${want}px`;
    const full = el.offsetHeight < want - 1;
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
    <div data-enter-field="" className={`group/field relative ${className}`}>
      <label
        data-align={name}
        htmlFor={id}
        className={`flex items-center ${LABEL} before:h-px before:w-0 before:bg-ink before:transition-[width,margin] before:duration-300 before:content-[''] group-focus-within/field:before:mr-[10px] group-focus-within/field:before:w-[18px] motion-reduce:before:transition-none`}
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
          className={`${INPUT} ${MESSAGE_MAX} contact-field resize-none overflow-hidden ${boxClassName}`}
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
        className={`${NOTE} absolute top-full right-0 left-0 mt-[max(4px,calc(6*var(--u)))] items-center gap-[0.6em] text-ink ${error ? "flex" : "hidden"}`}
      >
        <span
          aria-hidden
          className="grid size-[1.35em] shrink-0 place-items-center rounded-full bg-ink text-[0.8em] leading-none text-paper"
        >
          !
        </span>
        {error}
      </p>
    </div>
  );
}

type Status = "idle" | "sending" | "sent" | "failed";

/**
 * A new id for a submission: the route has it sent once per id. Not
 * `crypto.randomUUID`, which a page served over plain http (a phone on the
 * local network) doesn't have.
 */
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

const FIELDS: ContactField[] = ["name", "email", "message"];

/**
 * How the form is arranged.
 *
 * - `column`: one field under another, the contact section's.
 * - `door`: the hero door's, which is wide and low. The name over the email,
 *   the message beside them as tall as the two, the button under it all. In a
 *   door too narrow for two columns (a phone's) it is a column again. The
 *   width is the door's, so it is a container query: its panel is the
 *   `@container`.
 *
 * A gap is never under what a field's complaint needs, which is laid in it.
 */
const LAYOUTS = {
  column: {
    form: "mt-[calc(12*var(--u))]",
    field: "mb-[max(38px,calc(42*var(--u)))]",
    message: "",
    box: "",
    send: "mt-[calc(8*var(--u))]",
  },
  door: {
    form: "grid grow content-between gap-x-[calc(48*var(--u))] gap-y-[max(27px,calc(33*var(--u)))] @xl:grid-cols-2",
    field: "",
    message:
      "@xl:col-start-2 @xl:row-span-2 @xl:row-start-1 @xl:grid @xl:grid-rows-[auto_minmax(0,1fr)]",
    // In two columns, the cell's height less the gap under the label. In one,
    // three lines: the door grows with it, and has only so much screen above.
    box: "max-h-[calc(3lh+20*var(--u)+2px)]! @xl:h-[calc(100%-6*var(--u))]! @xl:max-h-none!",
    send: "@xl:col-span-2",
  },
};

/**
 * The form: three fields. A field is checked once it has been left with
 * something in it (or left empty after that), and again as it is edited
 * while it is wrong; all of them on send, with focus taken to the first wrong
 * one. The rules are the route's own (../validate).
 *
 * Sent, it gives way to a thank-you in its place.
 * Failed, it says so under the button, with the address to write to instead.
 */
export default function ContactForm({
  layout = "column",
  labelledBy,
  onTyping,
  onSent,
}: {
  layout?: keyof typeof LAYOUTS;
  /** the id of the heading that names it */
  labelledBy: string;
  /**
   * Told when a field takes focus, and when focus has left the form (or the
   * form has gone). Has to be stable: it is an effect's dependency.
   */
  onTyping?: (typing: boolean) => void;
  /** told once a message has gone */
  onSent?: () => void;
}) {
  const at = LAYOUTS[layout];
  const formRef = useRef<HTMLFormElement>(null);
  const thanksRef = useRef<HTMLParagraphElement>(null);
  const touched = useRef(new Set<ContactField>());
  // what was last sent, and as what: trying the same again keeps its id, so a
  // message whose answer got lost isn't mailed twice
  const last = useRef({ id: "", fields: "" });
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

  const onFocus = () => onTyping?.(true);
  const onBlurForm = (e: FocusEvent<HTMLFormElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      onTyping?.(false);
    }
  };
  useEffect(() => () => onTyping?.(false), [onTyping]);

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

    const written = JSON.stringify(fields);
    if (last.current.fields !== written) {
      last.current = { id: newId(), fields: written };
    }

    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // the honeypot goes too: the route drops a message that filled it in
        body: JSON.stringify({
          ...fields,
          company: data.company ?? "",
          id: last.current.id,
        }),
      });

      if (res.ok) {
        last.current = { id: "", fields: "" };
        setSender(fields.name.split(/\s+/)[0] ?? "");
        setStatus("sent");
        onTyping?.(false);
        onSent?.();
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
            className="h-px w-[max(24px,calc(40*var(--u)))] shrink-0 bg-ink"
          />
          <span>Message sent</span>
        </h3>
        <p
          ref={thanksRef}
          tabIndex={-1}
          className="mt-[calc(28*var(--u))] font-display text-[max(26px,calc(46*var(--u)))] leading-none break-words text-ink uppercase outline-none"
        >
          {sender ? `Thanks, ${sender}!` : "Thanks!"}
        </p>
        <p
          className={`mt-[calc(18*var(--u))] max-w-[34ch] text-[max(15px,calc(19*var(--u)))] leading-[1.45] text-ink`}
        >
          Your message is on its way. I usually reply within 1–2 working days.
        </p>
        <button
          type="button"
          onClick={again}
          className={`mt-[calc(26*var(--u))] cursor-pointer border-b border-ink pb-1 ${LABEL} outline-ink focus-visible:outline-2 focus-visible:outline-offset-4`}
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
        aria-labelledby={labelledBy}
        className={at.form}
      >
        <Field
          name="name"
          label="Your name"
          type="text"
          autoComplete="name"
          className={at.field}
          error={errors.name}
          onBlur={onBlur}
          onEdit={onEdit}
        />
        <Field
          name="email"
          label="Your email"
          type="email"
          autoComplete="email"
          className={at.field}
          error={errors.email}
          onBlur={onBlur}
          onEdit={onEdit}
        />
        <Field
          name="message"
          label="Your message"
          multiline
          className={`${at.field} ${at.message}`}
          boxClassName={at.box}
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
          className={`${at.send} flex flex-wrap items-center gap-x-[calc(22*var(--u))] gap-y-3`}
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
            className={`inline-flex items-center justify-between gap-[max(20px,calc(30*var(--u)))] rounded-xs border py-[max(12px,calc(16*var(--u)))] pr-[max(18px,calc(24*var(--u)))] pl-[max(16px,calc(22*var(--u)))] text-[max(12px,calc(15*var(--u)))] leading-none tracking-[0.15em] whitespace-nowrap uppercase outline-ink transition-[background-color,border-color,color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 ${
              sending
                ? "cursor-progress border-ink/30 bg-transparent text-ink/60"
                : "fly-button group/button cursor-pointer border-ink bg-ink text-paper"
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
            <p role="alert" className={`${NOTE} min-w-0 flex-1 text-ink`}>
              That didn’t go through. Please try again, or{" "}
              <a
                href={`mailto:${EMAIL}`}
                className="underline underline-offset-2 outline-ink focus-visible:outline-2"
              >
                email me
              </a>
              .
            </p>
          ) : (
            <p className={`${NOTE} min-w-0 flex-1 text-ink/72`}>
              I’ll only use your details to reply.
            </p>
          )}
        </div>
      </form>
    </>
  );
}
