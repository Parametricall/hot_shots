import { ShareIcon, SquarePlusIcon, XIcon } from "lucide-react";
import { Button } from "~/components/ui/button";
import { useInstallOffer } from "~/lib/use-install-offer";
import { cn } from "~/lib/utils";

type InstallBannerProps = {
  /** The name it gets on the home screen. */
  name: string;
  /**
   * `prompt`: the browser can install it (Chrome, Edge, Android). `ios`: iPhone and iPad have no
   * install button, so it says how to add it by hand.
   */
  offer: "prompt" | "ios";
  onInstall?: () => void;
  onDismiss: () => void;
  className?: string;
};

/** Offers to put the site on the home screen. `useInstallOffer()` says when, and which offer. */
export function InstallBanner({
  name,
  offer,
  onInstall,
  onDismiss,
  className,
}: InstallBannerProps) {
  return (
    <div
      role="status"
      className={cn(
        "flex items-center gap-3 rounded-xl border bg-card py-3 pr-2 pl-4 text-card-foreground shadow-xs",
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Add {name} to your home screen</p>
        <p className="text-sm text-muted-foreground">
          {offer === "prompt" ? (
            "It opens full screen, like an app."
          ) : (
            <>
              Tap Share{" "}
              <ShareIcon
                className="inline size-4 align-text-bottom"
                aria-label="(the square with an arrow)"
              />{" "}
              (under ••• in newer Safari), then{" "}
              <span className="font-medium whitespace-nowrap text-foreground">
                <SquarePlusIcon className="inline size-4 align-text-bottom" aria-hidden /> Add to
                Home Screen
              </span>
              .
            </>
          )}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {offer === "prompt" && (
          <Button size="sm" onClick={onInstall}>
            Install
          </Button>
        )}
        <Button size="icon" variant="ghost" aria-label="Not now" onClick={onDismiss}>
          <XIcon />
        </Button>
      </div>
    </div>
  );
}

type InstallOfferBannerProps = Pick<InstallBannerProps, "name" | "className">;

/** The banner wired to `useInstallOffer()`: it shows only when there is something to offer. */
export function InstallOfferBanner({ name, className }: InstallOfferBannerProps) {
  const { offer, install, dismiss } = useInstallOffer();

  if (offer === "none") return null;

  return (
    <InstallBanner
      name={name}
      offer={offer}
      onInstall={install}
      onDismiss={dismiss}
      className={className}
    />
  );
}
