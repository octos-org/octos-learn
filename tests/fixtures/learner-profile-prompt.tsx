// Shows the learner profile prompt over any page: nothing in the product opens it yet.
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { useLearnerProfilePrompt } from "../../src/learning/learner-profile/use-learner-profile-prompt";

export function showPrompt(): Promise<unknown> {
  return new Promise((resolve) => {
    const Host = () => {
      const { ask, dialog } = useLearnerProfilePrompt();
      useEffect(() => { void ask().then(resolve); }, [ask]);
      return dialog;
    };
    createRoot(document.body.appendChild(document.createElement("div"))).render(<Host />);
  });
}
