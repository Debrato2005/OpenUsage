"use client";

import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { Spinner } from "./spinner";

export const buttonVariants = cva(
  "coss-button relative inline-flex shrink-0 cursor-pointer items-center justify-center font-medium pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 disabled:pointer-events-none data-loading:select-none data-loading:text-transparent [&_svg:not([class*='opacity-'])]:opacity-80 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:-mx-0.5 [&_svg]:shrink-0",
  {
    defaultVariants: {
      size: "default",
      variant: "default",
    },
    variants: {
      size: {
        default: "h-9 gap-2 whitespace-nowrap px-[calc(--spacing(3)-1px)] text-base sm:h-8 sm:text-sm",
        icon: "size-9 gap-2 whitespace-nowrap text-base sm:size-8 sm:text-sm",
        sm: "h-8 gap-1.5 whitespace-nowrap px-[calc(--spacing(2.5)-1px)] text-base sm:h-7 sm:text-sm",
        wrap: "h-auto max-w-full gap-2 whitespace-normal px-[calc(--spacing(3)-1px)] text-base sm:h-8 sm:text-sm",
      },
      variant: {
        default: "key-go",
        destructive: "key-bad",
        "destructive-outline": "key-warn",
        ghost: "key-plain",
        link: "key-link underline-offset-4 hover:underline",
        outline: "key",
        secondary: "key",
      },
    },
  },
);

export interface ButtonProps extends useRender.ComponentProps<"button"> {
  variant?: VariantProps<typeof buttonVariants>["variant"];
  size?: VariantProps<typeof buttonVariants>["size"];
  loading?: boolean;
}

export function Button({
  className,
  variant,
  size,
  render,
  children,
  loading = false,
  disabled: disabledProp,
  ...props
}: ButtonProps): React.ReactElement {
  const isDisabled: boolean = Boolean(loading || disabledProp);
  const typeValue: React.ButtonHTMLAttributes<HTMLButtonElement>["type"] =
    render ? undefined : "button";

  const defaultProps = {
    children: (
      <>
        {/* Keep plain-label hit testing on the native button: WebKit bug 316027. */}
        {render === undefined && typeof children === "string" ? (
          <span className="pointer-events-none">{children}</span>
        ) : (
          children
        )}
        {loading && (
          <Spinner
            className="pointer-events-none absolute"
            data-slot="button-loading-indicator"
          />
        )}
      </>
    ),
    className: buttonVariants({ className, size, variant }),
    "aria-disabled": loading || undefined,
    "data-loading": loading ? "" : undefined,
    "data-slot": "button",
    disabled: isDisabled,
    type: typeValue,
  };

  return useRender({
    defaultTagName: "button",
    props: mergeProps<"button">(defaultProps, props),
    render,
  });
}
