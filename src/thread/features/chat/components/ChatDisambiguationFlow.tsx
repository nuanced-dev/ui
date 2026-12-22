import { useComposerOptions, useThreadHost } from "../../../host.js";
import { Input } from "../../../components/ui/input.js";
import { CommandButton } from "../../../../detent/ui/CommandButton.js";
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type Ref } from "react";
import type { AppSnapshot, UserInputAnswerMap, UserInputOption, UserInputRequest } from "../../../shared/models.js";

export type UserInputSelection = {
  value: string;
  source: "option" | "other" | "omit";
};

export type ChatDisambiguationDraftState = {
  requestId: string;
  currentIndex: number;
  selections: Record<string, UserInputSelection>;
  optionIndex: number;
  isCustomAnswerMode: boolean;
  customAnswerValue: string;
  submitError?: string;
};

type OptionEntry = UserInputOption & {
  isOtherOption?: boolean;
  isOmitOption?: boolean;
};

type ChatDisambiguationFlowProps = {
  focusRef: Ref<() => void>;
  request: UserInputRequest;
  workspaceId?: string;
  specId?: string;
  draft: ChatDisambiguationDraftState;
  onDraftChange: (nextDraft: ChatDisambiguationDraftState) => void;
  onDraftResolved: () => void;
  updateSnapshot: (next: AppSnapshot) => void;
};

function normalizeOptionAnswer(rawValue: string): string {
  return rawValue.replace(/\s*\(recommended\)\s*$/i, "").trim().toLowerCase();
}

function optionsForQuestion(request: UserInputRequest, index: number): OptionEntry[] {
  const question = request.questions[index];
  const base: OptionEntry[] = [...(question.options ?? []), ...(question.isOptional ? [{ label: "Leave unset", isOmitOption: true }] : [])];
  if (!question.isOther) {
    return base;
  }
  return [...base, { label: "Write your own", isOtherOption: true }];
}

function buildUserInputAnswers(request: UserInputRequest, selections: Record<string, UserInputSelection>): UserInputAnswerMap | undefined {
  const answers: UserInputAnswerMap = Object.create(null);
  for (const question of request.questions) {
    if (question.isOptional && selections[question.id]?.source === "omit") continue;
    const selected = question.preserveOptionValues ? selections[question.id]?.value : selections[question.id]?.value?.trim();
    if (selected === undefined || (!selected && !question.allowEmptyAnswer)) {
      return undefined;
    }
    answers[question.id] = { answers: [selected] };
  }
  return answers;
}

export function createInitialChatDisambiguationDraft(request: UserInputRequest): ChatDisambiguationDraftState {
  return {
    requestId: request.id,
    currentIndex: 0,
    selections: {},
    optionIndex: 0,
    isCustomAnswerMode: optionsForQuestion(request, 0).length === 0,
    customAnswerValue: "",
    submitError: undefined
  };
}

export function ChatDisambiguationFlow({
  focusRef,
  request,
  workspaceId,
  specId,
  draft,
  onDraftChange,
  onDraftResolved,
  updateSnapshot
}: ChatDisambiguationFlowProps): ReactElement {
  const host = useThreadHost();
  const { allowQuestionDismiss = true } = useComposerOptions();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const groupRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const customAnswerRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const isMountedRef = useRef(true);
  const inFlightRequestRef = useRef<AbortController | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const {
    currentIndex,
    selections,
    optionIndex,
    isCustomAnswerMode,
    customAnswerValue,
    submitError
  } = draft;

  const currentQuestion = request.questions[currentIndex];
  const questionOptions = useMemo(() => optionsForQuestion(request, currentIndex), [currentIndex, request]);
  const isFreeTextOnly = questionOptions.length === 0;

  const beginDisambiguationRequest = useCallback((): AbortController => {
    inFlightRequestRef.current?.abort();
    const controller = new AbortController();
    inFlightRequestRef.current = controller;
    return controller;
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      inFlightRequestRef.current?.abort();
      inFlightRequestRef.current = null;
    };
  }, []);

  useEffect(() => {
    inFlightRequestRef.current?.abort();
    inFlightRequestRef.current = null;
    setIsSubmitting(false);
  }, [request.id]);

  const updateDraft = useCallback(
    (changes: Partial<ChatDisambiguationDraftState>): ChatDisambiguationDraftState => {
      const nextDraft = {
        ...draftRef.current,
        requestId: request.id,
        ...changes
      };
      onDraftChange(nextDraft);
      return nextDraft;
    },
    [onDraftChange, request.id]
  );

  const editAnswer = (index: number): void => {
    if (isSubmitting) return;
    const question = request.questions[index];
    const selection = selections[question.id];
    const options = optionsForQuestion(request, index);
    const selectedIndex = options.findIndex(option => selection?.source === "omit"
      ? option.isOmitOption
      : !option.isOtherOption && !option.isOmitOption && (question.preserveOptionValues
        ? (option.value ?? option.label) : normalizeOptionAnswer(option.label)) === selection?.value);
    updateDraft({ currentIndex: index, optionIndex: Math.max(0, selectedIndex),
      isCustomAnswerMode: selection?.source === "other" || options.length === 0,
      customAnswerValue: selection?.source === "other" ? selection.value : "",
      submitError: undefined });
  };

  useImperativeHandle(focusRef, () => () => {
    const field = customAnswerRef.current ?? optionRefs.current[draftRef.current.optionIndex];
    field?.scrollIntoView({ block: "center" });
    field?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    // An arriving question must leave a draft or document being edited in focus.
    const active = document.activeElement;
    if (active !== document.body && !groupRef.current?.contains(active)) return;
    const field = customAnswerRef.current;
    if (field) {
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    } else {
      optionRefs.current[draftRef.current.optionIndex]?.focus();
    }
  }, [request.id, currentIndex, isCustomAnswerMode, isFreeTextOnly]);

  const cancelDisambiguation = useCallback(async (): Promise<void> => {
    if (isSubmitting) {
      return;
    }
    const requestController = beginDisambiguationRequest();
    const draftWithoutError = updateDraft({ submitError: undefined });
    setIsSubmitting(true);
    try {
      const nextSnapshot = await host.respondToUserInput({
        requestId: request.id,
        workspaceId,
        specId,
        answers: {}
      });
      if (!requestController.signal.aborted && isMountedRef.current) {
        updateSnapshot(nextSnapshot);
        onDraftResolved();
      }
    } catch (error) {
      if (!requestController.signal.aborted && isMountedRef.current) {
        onDraftChange({
          ...draftWithoutError,
          submitError: error instanceof Error ? error.message : String(error)
        });
      }
    } finally {
      if (!requestController.signal.aborted && isMountedRef.current) {
        setIsSubmitting(false);
      }
      if (inFlightRequestRef.current === requestController) {
        inFlightRequestRef.current = null;
      }
    }
  }, [
    beginDisambiguationRequest,
    isSubmitting,
    onDraftChange,
    onDraftResolved,
    request.id,
    specId,
    updateDraft,
    updateSnapshot,
    workspaceId
  ]);

  const submitFinalAnswers = useCallback(
    async (nextSelections: Record<string, UserInputSelection>, draftForSubmit: ChatDisambiguationDraftState): Promise<void> => {
      const answers = buildUserInputAnswers(request, nextSelections);
      if (!answers) {
        return;
      }
      const requestController = beginDisambiguationRequest();
      const draftWithoutError = {
        ...draftForSubmit,
        selections: nextSelections,
        submitError: undefined
      };
      onDraftChange(draftWithoutError);
      setIsSubmitting(true);
      try {
        const nextSnapshot = await host.respondToUserInput({
          requestId: request.id,
          workspaceId,
          specId,
          answers
        });
        if (!requestController.signal.aborted && isMountedRef.current) {
          updateSnapshot(nextSnapshot);
          onDraftResolved();
        }
      } catch (error) {
        if (!requestController.signal.aborted && isMountedRef.current) {
          onDraftChange({
            ...draftWithoutError,
            submitError: error instanceof Error ? error.message : String(error)
          });
        }
      } finally {
        if (!requestController.signal.aborted && isMountedRef.current) {
          setIsSubmitting(false);
        }
        if (inFlightRequestRef.current === requestController) {
          inFlightRequestRef.current = null;
        }
      }
    },
    [beginDisambiguationRequest, onDraftChange, onDraftResolved, request, specId, updateSnapshot, workspaceId]
  );

  const saveAnswer = useCallback(
    async (nextSelection: UserInputSelection): Promise<void> => {
      if (isSubmitting || !currentQuestion) {
        return;
      }
      const nextSelections: Record<string, UserInputSelection> = {
        ...selections,
        [currentQuestion.id]: nextSelection
      };

      if (currentIndex >= request.questions.length - 1) {
        const nextDraft = {
          ...draft,
          selections: nextSelections,
          submitError: undefined
        };
        await submitFinalAnswers(nextSelections, nextDraft);
        return;
      }

      const nextQuestionOptions = optionsForQuestion(request, currentIndex + 1);
      const nextQuestion = request.questions[currentIndex + 1];
      const previousSelection = nextSelections[nextQuestion.id];
      const previousOptionIndex = nextQuestionOptions.findIndex(option => previousSelection?.source === "omit"
        ? option.isOmitOption
        : !option.isOtherOption && !option.isOmitOption && (nextQuestion.preserveOptionValues
          ? (option.value ?? option.label) : normalizeOptionAnswer(option.label)) === previousSelection?.value);
      onDraftChange({
        ...draft,
        selections: nextSelections,
        currentIndex: currentIndex + 1,
        optionIndex: Math.max(0, previousOptionIndex),
        customAnswerValue: previousSelection?.source === "other" ? previousSelection.value : "",
        isCustomAnswerMode: previousSelection?.source === "other" || nextQuestionOptions.length === 0,
        submitError: undefined
      });
    },
    [currentIndex, currentQuestion, draft, isSubmitting, onDraftChange, request, selections, submitFinalAnswers]
  );

  const submitCustomAnswer = useCallback(async (): Promise<void> => {
    const value = currentQuestion?.preserveOptionValues ? customAnswerValue : customAnswerValue.trim();
    if (!value && !currentQuestion?.allowEmptyAnswer) {
      return;
    }
    await saveAnswer({ value, source: "other" });
  }, [currentQuestion?.allowEmptyAnswer, currentQuestion?.preserveOptionValues, customAnswerValue, saveAnswer]);

  const exitCustomAnswerMode = useCallback((): boolean => {
    if (isSubmitting || isFreeTextOnly || !isCustomAnswerMode) {
      return false;
    }
    updateDraft({
      isCustomAnswerMode: false,
      customAnswerValue: "",
      submitError: undefined
    });
    return true;
  }, [isCustomAnswerMode, isFreeTextOnly, isSubmitting, updateDraft]);

  const chooseOptionByIndex = useCallback(
    async (nextOptionIndex: number): Promise<void> => {
      const selected = questionOptions[nextOptionIndex];
      if (!selected) {
        return;
      }
      if (selected.isOtherOption) {
        updateDraft({
          isCustomAnswerMode: true,
          customAnswerValue: "",
          submitError: undefined
        });
        return;
      }
      if (selected.isOmitOption) {
        await saveAnswer({ value: "", source: "omit" });
        return;
      }
      await saveAnswer({
        value: currentQuestion?.preserveOptionValues ? (selected.value ?? selected.label) : normalizeOptionAnswer(selected.label),
        source: "option"
      });
    },
    [currentQuestion?.preserveOptionValues, questionOptions, saveAnswer, updateDraft]
  );

  const onLocalInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submitCustomAnswer();
    }
  };

  const onOptionKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || isSubmitting ||
        event.metaKey || event.ctrlKey || event.altKey) return;
    // Enter and Space activate the focused button through its native click.
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const count = questionOptions.length;
      const next = (index + (event.key === "ArrowDown" ? 1 : -1) + count) % count;
      optionRefs.current[next]?.focus();
    } else if (currentQuestion?.isOther && event.key.length === 1 && event.key !== " ") {
      event.preventDefault();
      updateDraft({ isCustomAnswerMode: true, customAnswerValue: event.key, submitError: undefined });
    }
  };

  const onQuestionKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (!exitCustomAnswerMode() && allowQuestionDismiss) void cancelDisambiguation();
  };

  const answeredQuestions = request.questions
    .map((question, index) => ({ question, index, selection: selections[question.id] }))
    .filter((entry) => entry.selection && entry.index < currentIndex);
  const answerRow = currentQuestion ? (
    <div className="flex flex-col items-end gap-2 max-w-[66ch]" data-testid="chat-inline-answer-row">
      {currentQuestion.isSecret ? (
        <Input appearance="answer"
          ref={(element) => {
            customAnswerRef.current = element;
          }}
          aria-label={currentQuestion.question}
          type="password"
          value={customAnswerValue}
          onChange={(event) => updateDraft({ customAnswerValue: event.target.value, submitError: undefined })}
          onKeyDown={onLocalInputKeyDown}
          placeholder={currentQuestion.isOther ? "Type your answer" : "Your answer"}
          disabled={isSubmitting}
        />
      ) : (
        <textarea
          ref={(element) => {
            customAnswerRef.current = element;
          }}
          aria-label={currentQuestion.question}
          className="disambiguation-inline-input disambiguation-inline-textarea w-full border border-border rounded-lg bg-card text-text py-2 px-[var(--gap-control)]"
          value={customAnswerValue}
          onChange={(event) => updateDraft({ customAnswerValue: event.target.value, submitError: undefined })}
          onKeyDown={onLocalInputKeyDown}
          placeholder={currentQuestion.isOther ? "Type your answer — Shift+Enter for a new line" : "Your answer — Shift+Enter for a new line"}
          disabled={isSubmitting}
        />
      )}
      <CommandButton variant="embedded"
        className="disambiguation-inline-submit"
        onClick={() => {
          void submitCustomAnswer();
        }}
        disabled={isSubmitting || (!customAnswerValue.trim() && !currentQuestion.allowEmptyAnswer)}
      >
        Continue
      </CommandButton>
    </div>
  ) : null;

  return (
    <div ref={groupRef} onKeyDown={onQuestionKeyDown} className="flex flex-col gap-2 pt-1 pb-2" data-testid="chat-inline-disambiguation">
      <div className="chat-message chat-message-assistant">
        <div className="assistant-document pt-2 pb-2">
          <div className="disambiguation-inline-section-label">Input required</div>
          <p className="disambiguation-inline-paragraph text-text-secondary">
            Choose an answer or type your own. {allowQuestionDismiss
              ? "Press Esc here to go back or cancel the question."
              : "Use Stop to end this task."}
          </p>
        </div>
      </div>

      {answeredQuestions.map(({ question, index, selection }) => (
        <div className="flex flex-col gap-[var(--gap-compact)]" key={question.id}>
          <div className="chat-message chat-message-assistant">
            <div className="assistant-document pt-2 pb-2">
              {question.header ? <div className="disambiguation-inline-section-label">{question.header}</div> : null}
              <p className="disambiguation-inline-paragraph m-0">{question.question}</p>
            </div>
          </div>
          <div className="chat-message chat-message-user">
            <div className="message-content">{selection?.source === "omit" ? "Left unset" : question.isSecret ? "••••" : selection?.value}</div>
            <CommandButton variant="embedded" className="disambiguation-inline-submit" disabled={isSubmitting}
              aria-label={`Edit answer to ${question.question}`} onClick={() => editAnswer(index)}>
              Edit
            </CommandButton>
          </div>
        </div>
      ))}

      {currentQuestion ? (
        <div className="flex flex-col gap-[var(--gap-compact)]">
          <div className="chat-message chat-message-assistant">
            <div className="assistant-document pt-2 pb-2">
              {currentQuestion.header ? <div className="disambiguation-inline-section-label">{currentQuestion.header}</div> : null}
              <p className="disambiguation-inline-paragraph m-0">{currentQuestion.question}</p>
              {questionOptions.length > 0 ? (
                <div className="mt-2 flex flex-col gap-1.5 max-w-[66ch]" data-testid="chat-inline-option-stack">
                  <div className="flex flex-col gap-1.5" data-testid="chat-inline-option-list">
                    {questionOptions.map((option, index) => (
                      <CommandButton variant="embedded"
                        key={`${currentQuestion.id}-${option.label}-${index}`}
                        ref={button => { optionRefs.current[index] = button; }}
                        onFocus={() => { if (index !== optionIndex) updateDraft({ optionIndex: index }); }}
                        onKeyDown={event => onOptionKeyDown(event, index)}
                        className={`disambiguation-inline-option${!isCustomAnswerMode && optionIndex === index ? " active" : ""}`}
                        onClick={() => {
                          void chooseOptionByIndex(index);
                        }}
                        disabled={isSubmitting}
                      >
                        <span>{option.label}</span>
                        {option.description ? <span className="text-text-secondary text-[11px] leading-[1.5]">{option.description}</span> : null}
                      </CommandButton>
                    ))}
                  </div>
                  {isCustomAnswerMode ? answerRow : null}
                </div>
              ) : null}
              {isFreeTextOnly ? <div className="mt-2">{answerRow}</div> : null}
            </div>
          </div>
        </div>
      ) : null}

      {submitError ? <div className="border border-error bg-error/10 text-error text-[11px] py-2 px-[var(--gap-label)] rounded-sm">{submitError}</div> : null}
    </div>
  );
}
