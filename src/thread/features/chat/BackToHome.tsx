import { ArrowLeftIcon } from "../../components/ui/icons.js";

type BackToHomeProps = { onClick: () => void } & (
  | { presentation: "empty"; className?: never }
  | { presentation?: "header"; className: string }
);

export function BackToHome({ onClick, className, presentation }: BackToHomeProps) {
  const empty = presentation === "empty";
  return (
    <button type="button" className={empty ? "secondary" : className} aria-label="Back to Home" onClick={onClick}>
      {empty ? "Back to Home" : <><ArrowLeftIcon /> Home</>}
    </button>
  );
}
