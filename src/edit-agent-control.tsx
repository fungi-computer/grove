import type { AppWindow } from "@fungi.computer/agar";
import { Schema } from "effect";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  FormFields,
  SchemaForm,
  field,
  useSchemaForm,
  useSchemaFormStatus,
} from "@fungi.computer/caps/form";
import { Button } from "@fungi.computer/caps/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@fungi.computer/caps/components/dialog";
import { FormFooter } from "@fungi.computer/caps/components/field";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import { Input } from "@fungi.computer/caps/components/input";
import type { Avatar } from "@fungi.computer/sprite/avatar";
import { Pencil } from "lucide-react";
import { AgentAvatarPicker } from "./agent-avatar-picker.js";

const nameSchema = Schema.Trim.check(
  Schema.isMinLength(1, { message: "Give your Agent a name." }),
  Schema.isMaxLength(256, { message: "Use at most 256 characters." }),
);

/**
 * Owner-only edit control for the selected Agent in navigation. Collapsed, it
 * is the Agent's name (`title`) and one small pencil button. The pencil opens
 * a dialog with the fields the host lets this person change: the name
 * (`rename`) and the avatar every conversation with the Agent shows
 * (`setAvatar`).
 */
export function EditAgentControl({
  agentId,
  appWindow,
  name,
  avatar,
  rename,
  setAvatar,
  title,
}: {
  agentId: string;
  appWindow?: Pick<AppWindow, "onRecoverUnsavedText"> | undefined;
  name: string;
  avatar: Avatar;
  /** Absent when the host grants no rename. */
  rename?: (agentId: string, name: string) => Promise<boolean>;
  /** Absent when the host grants no avatar change. */
  setAvatar?: (agentId: string, avatar: Avatar) => Promise<boolean>;
  /** The name as the header shows it, left of the pencil. */
  title?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {title}
      <IconButton
        aria-label="Edit Agent"
        aria-haspopup="dialog"
        icon={<Pencil size={14} aria-hidden="true" />}
        onClick={() => {
          setOpen(true);
        }}
      />
      <EditAgentDialog
        appWindow={appWindow}
        open={open}
        agentId={agentId}
        name={name}
        avatar={avatar}
        {...(rename ? { rename } : {})}
        {...(setAvatar ? { setAvatar } : {})}
        onClose={() => {
          setOpen(false);
        }}
      />
    </>
  );
}

function EditAgentDialog({
  open,
  agentId,
  appWindow,
  name,
  avatar,
  rename,
  setAvatar,
  onClose,
}: {
  open: boolean;
  agentId: string;
  appWindow?: Pick<AppWindow, "onRecoverUnsavedText"> | undefined;
  name: string;
  avatar: Avatar;
  rename?: (agentId: string, name: string) => Promise<boolean>;
  setAvatar?: (agentId: string, avatar: Avatar) => Promise<boolean>;
  onClose: () => void;
}) {
  const [saving, setSaving] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !saving) onClose();
      }}
    >
      <DialogContent className="z-50 flex flex-col gap-lg" keepMounted={false}>
        <DialogHeader>
          <DialogTitle>Edit Agent</DialogTitle>
          <DialogDescription>
            Changes show in every conversation with {name}.
          </DialogDescription>
        </DialogHeader>
        <EditAgentForm
          appWindow={appWindow}
          agentId={agentId}
          name={name}
          avatar={avatar}
          {...(rename ? { rename } : {})}
          {...(setAvatar ? { setAvatar } : {})}
          onSaving={setSaving}
          onClose={onClose}
        />
      </DialogContent>
    </Dialog>
  );
}

function EditAgentForm({
  agentId,
  appWindow,
  name,
  avatar,
  rename,
  setAvatar,
  onSaving,
  onClose,
}: {
  agentId: string;
  appWindow?: Pick<AppWindow, "onRecoverUnsavedText"> | undefined;
  name: string;
  avatar: Avatar;
  rename?: (agentId: string, name: string) => Promise<boolean>;
  setAvatar?: (agentId: string, avatar: Avatar) => Promise<boolean>;
  onSaving: (saving: boolean) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(avatar);
  const schema = useMemo(
    () =>
      Schema.Struct({
        name: nameSchema.annotate(
          field<string>({
            label: "Name",
            render: (control) => (
              <Input
                id={control.id}
                name={control.name}
                aria-label="Agent name"
                aria-invalid={control["aria-invalid"]}
                aria-describedby={control["aria-describedby"]}
                autoFocus
                maxLength={256}
                disabled={control.disabled}
                value={control.value}
                onBlur={control.onBlur}
                onChange={(event) => {
                  control.onChange(event.currentTarget.value);
                }}
              />
            ),
          }),
        ),
      }),
    [],
  );
  const model = useSchemaForm({
    schema,
    defaultValues: { name },
    onSubmit: async ({ name: next }) => {
      onSaving(true);
      try {
        const renamed =
          rename === undefined ||
          next === name ||
          (await rename(agentId, next));
        const recolored =
          setAvatar === undefined ||
          draft === avatar ||
          (await setAvatar(agentId, draft));
        if (renamed && recolored) {
          onClose();
          return { kind: "saved" as const, values: { name: next } };
        }
        return { kind: "refused" as const };
      } finally {
        onSaving(false);
      }
    },
  });
  const { submitting, canSubmit } = useSchemaFormStatus(model);
  const appearance = useRef({ draft, avatar });
  appearance.current = { draft, avatar };
  useEffect(
    () =>
      appWindow?.onRecoverUnsavedText(() => {
        const state = model.form.state;
        return !state.isDefaultValue ||
          state.isSubmitting ||
          appearance.current.draft !== appearance.current.avatar
          ? [{ title: "Agent details", text: state.values.name }]
          : [];
      }),
    [appWindow, model],
  );
  return (
    <SchemaForm
      model={model}
      aria-label="Edit Agent"
      footer={
        <FormFooter divider={false}>
          <Button
            type="button"
            variant="ghost"
            disabled={submitting}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={submitting}
            disabled={submitting || !canSubmit}
          >
            Save
          </Button>
        </FormFooter>
      }
    >
      {rename ? <FormFields model={model} names={["name"]} /> : null}
      {setAvatar ? (
        <AgentAvatarPicker
          value={draft}
          disabled={submitting}
          onChange={setDraft}
        />
      ) : null}
    </SchemaForm>
  );
}
