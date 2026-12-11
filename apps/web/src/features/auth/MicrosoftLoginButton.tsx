import { MicrosoftLogo } from "./MicrosoftLogo";

interface MicrosoftLoginButtonProps {
  isLoading: boolean;
  onClick: () => void;
}

export function MicrosoftLoginButton({ isLoading, onClick }: MicrosoftLoginButtonProps) {
  return (
    <button
      type="button"
      className="ms-button"
      onClick={onClick}
      disabled={isLoading}
      aria-busy={isLoading}
    >
      <MicrosoftLogo />
      <span>{isLoading ? "Redirecting to Microsoft…" : "Continue with Microsoft"}</span>
    </button>
  );
}
