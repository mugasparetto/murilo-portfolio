import { CSSProperties, MouseEventHandler, ReactNode } from "react";

type ButtonSize = "sm" | "md" | "lg";

export interface GlowButtonProps {
  children?: ReactNode;
  size?: ButtonSize;
  /** px — also the corner radius the blobs travel round */
  radius?: number;
  /** fill behind the label */
  tint?: string;
  textColor?: string;
  disabled?: boolean;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  className?: string;
  type?: "button" | "submit" | "reset";
}

const SIZES: Record<ButtonSize, string> = {
  sm: "text-[0.875rem] px-[1rem] py-[0.675rem]",
  md: "text-[1rem] px-[30px] py-[14px]",
  lg: "text-[1.15rem] px-10 py-[18px]",
};

/**
 * A pill with a lit edge, after getlayers.ai's silver button: a static 140°
 * gradient ring (bright top-left, a fainter catch bottom-right) and two soft
 * blobs half a lap apart, circling the border inside a 1.5px ring mask.
 *
 * All CSS — see `.glow-button` in globals.css. It replaced <SpecularButton />,
 * which drew the shine in a WebGL context of its own: a second canvas beside
 * the scene's, with its own rAF loop and a layout read whenever the page moved.
 */
export default function GlowButton({
  children,
  size = "md",
  radius = 40,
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
      className={`glow-button relative m-0 inline-flex cursor-pointer items-center justify-center border-none font-medium leading-none tracking-[0.01em] outline-none active:scale-[0.97] disabled:cursor-default disabled:opacity-55 disabled:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-[3px] ${SIZES[size]}${className ? ` ${className}` : ""}`}
      style={
        {
          "--glow-radius": `${radius}px`,
          borderRadius: "var(--glow-radius)",
          background: tint,
          color: textColor,
        } as CSSProperties
      }
    >
      <span aria-hidden="true" className="glow-button-orbit">
        <span className="glow-button-blob" />
        <span className="glow-button-blob" />
      </span>
      <span className="relative z-[2]">{children}</span>
    </button>
  );
}
