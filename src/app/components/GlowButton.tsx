import { CSSProperties, MouseEventHandler, ReactNode } from "react";

export interface GlowButtonProps {
  children?: ReactNode;
  /** px — how far the cut runs along each side of the two cut corners */
  cut?: number;
  /** px — how thick the lit edge is */
  ring?: number;
  /** fill behind the label */
  tint?: string;
  textColor?: string;
  disabled?: boolean;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  /** the type, the padding and the gap between the children */
  className?: string;
  type?: "button" | "submit" | "reset";
}

/**
 * A square-cornered button, its top-left and bottom-right corners cut off, with
 * a lit edge after getlayers.ai's silver button: a static 140° gradient ring,
 * bright top-left with a fainter catch bottom-right, that fills in on hover.
 *
 * All CSS — see `.glow-button` in globals.css.
 */
export default function GlowButton({
  children,
  cut = 12,
  ring = 1,
  tint = "#000",
  textColor = "#fff",
  disabled = false,
  onClick,
  className = "",
  type = "button",
}: GlowButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`glow-button relative m-0 inline-flex cursor-pointer items-center justify-center border-none leading-none outline-white active:scale-[0.97] disabled:cursor-default disabled:opacity-55 disabled:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-[3px]${className ? ` ${className}` : ""}`}
      style={
        {
          "--glow-cut": `${cut}px`,
          "--glow-ring": `${ring}px`,
          "--glow-tint": tint,
          color: textColor,
        } as CSSProperties
      }
    >
      <span aria-hidden="true" className="glow-button-halo" />
      <span aria-hidden="true" className="glow-button-fill" />
      <span className="relative z-[2] inline-flex w-full items-center justify-center gap-[inherit] md:justify-between">
        {children}
      </span>
    </button>
  );
}
