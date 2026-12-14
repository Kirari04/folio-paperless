import { Check, ChevronDown, ChevronRight, Copy, FileText, Pencil, RotateCcw, Save, Trash2 } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Platform,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChoiceSheet } from '@/components/choice-sheet';
import { KeyboardSheet } from '@/components/keyboard-sheet';
import { ScreenHeader } from '@/components/screen-header';
import { MotionPressable as Pressable, hapticFeedback } from '@/components/motion';
import { IntakeRejectionList } from '@/components/intake-rejection-list';
import { createThemedStyleSheet, fonts, palette, radii } from '@/constants/theme';
import { appSessionStartedAt, useApp } from '@/context/app-context';
import { useI18n, type TranslationKey } from '@/i18n';
import { presentRuntimeError } from '@/i18n/error-presentation';
import { sanitizeIntakeFilename } from '@/lib/intake';
import { intakePermissionState } from '@/lib/intake-permissions';
import {
  applyUploadPreset,
  lastUsedCreatedDateForPreset,
  parseDocumentLinkInput,
  stalePresetReferences,
  uploadMetadataFieldProvenance,
  validateUploadMetadata,
} from '@/lib/upload-metadata';
import {
  availableUploadDetails,
  previousUploadDetails,
  undoUploadDetails,
  type UploadBatchPrefill,
} from '@/lib/upload-batch-prefill';
import { useLocalSearchParams, useRouter } from '@/lib/router';
import type { PaperlessOption } from '@/types/document';
import {
  UPLOAD_PRESET_SCHEMA_VERSION,
  defaultUploadMetadataDraft,
  type ExplicitValue,
  type IntakeSource,
  type UploadPresetCreatedDate,
  type UploadMetadataDraft,
  type UploadPreset,
} from '@/types/tasks';

const uploadFieldLabelKeys: Record<keyof UploadMetadataDraft, TranslationKey> = {
  title: 'intake.title',
  created: 'intake.createdDate',
  correspondent: 'intake.correspondent',
  documentType: 'intake.documentType',
  tags: 'intake.tags',
  storagePath: 'intake.storagePath',
  archiveSerialNumber: 'intake.archiveSerial',
  owner: 'intake.owner',
  workflow: 'intake.workflow',
  customFields: 'intake.customFields',
};

function replaceField<K extends keyof UploadMetadataDraft>(
  draft: UploadMetadataDraft,
  key: K,
  value: UploadMetadataDraft[K],
) {
  return { ...draft, [key]: value };
}

function optionValue(option?: PaperlessOption): ExplicitValue<PaperlessOption> {
  return option ? { state: 'value', value: option } : { state: 'unset' };
}

type UploadChoiceProps = {
  disabled?: boolean;
  label: string;
  options: PaperlessOption[];
  quickCreate?: (name: string) => Promise<PaperlessOption>;
} & (
  | { multiple?: false; value: ExplicitValue<PaperlessOption>; onChange: (value: ExplicitValue<PaperlessOption>) => void }
  | { multiple: true; value: ExplicitValue<PaperlessOption[]>; onChange: (value: ExplicitValue<PaperlessOption[]>) => void }
);

function OptionPicker(props: UploadChoiceProps) {
  const { disabled, label, options, quickCreate } = props;
  const { t, formatList } = useI18n();
  const [open, setOpen] = useState(false);
  const selected = props.multiple
    ? props.value.state === 'value' ? props.value.value : []
    : props.value.state === 'value' ? [props.value.value] : [];
  const summary = selected.length
    ? formatList(selected.map((option) => option.pathLabel || option.name))
    : t('intake.paperlessDecide');
  return (
    <>
      <Pressable
        accessibilityLabel={label}
        accessibilityValue={{ text: summary }}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => { Keyboard.dismiss(); setOpen(true); }}
        style={styles.picker}>
        <Text style={styles.pickerLabel}>{label}</Text>
        <Text numberOfLines={2} style={[styles.pickerValue, !!selected.length && styles.pickerSelected]}>{summary}</Text>
        {!disabled && <ChevronRight size={17} color={palette.muted} />}
      </Pressable>
      {open && !disabled && (
        <ChoiceSheet
          visible
          title={label}
          options={options}
          multiple={props.multiple}
          allowNone
          noneLabel={t('intake.paperlessDecide')}
          selectedIds={selected.map((option) => option.id)}
          onCreate={quickCreate}
          onClose={() => setOpen(false)}
          onConfirm={(choices) => {
            if (props.multiple) {
              props.onChange(choices.length ? { state: 'value', value: choices } : { state: 'unset' });
            } else {
              props.onChange(optionValue(choices[0]));
            }
          }}
        />
      )}
    </>
  );
}

function titleValue(draft: UploadMetadataDraft) {
  return draft.title.state === 'value' ? draft.title.value : '';
}

function dateValue(draft: UploadMetadataDraft) {
  return draft.created.state === 'value' ? draft.created.value : '';
}

function asnValue(draft: UploadMetadataDraft) {
  return draft.archiveSerialNumber.state === 'value'
    ? String(draft.archiveSerialNumber.value)
    : '';
}

export default function IntakeScreen() {
  const router = useRouter();
  const { formatList, formatNumber, t } = useI18n();
  const { batchId } = useLocalSearchParams<{ batchId?: string }>();
  const {
    activeProfile,
    catalog,
    creationCapabilities,
    intakeRejectionBatches,
    tasks,
    uploadPresets,
    createCatalogOption,
    updateUploadTask,
    submitUploadTasks,
    saveUploadPreset,
    deleteUploadPreset,
    dismissIntakeRejectionBatch,
  } = useApp();
  const batch = useMemo(() => tasks.filter((task) => {
    const editable = task.kind === 'upload'
      && (task.stage === 'preparing' || task.stage === 'queued' || task.stage === 'failed');
    return editable && (batchId ? task.batchId === batchId : task.stage === 'preparing')
      && !!task.localUri
      && !!task.metadata;
  }), [batchId, tasks]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, UploadMetadataDraft>>({});
  const [showDetails, setShowDetails] = useState(false);
  const [presetOpen, setPresetOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [presetCreatedDate, setPresetCreatedDate] = useState<UploadPresetCreatedDate>('paperless');
  const [presetFilenameTitle, setPresetFilenameTitle] = useState<UploadPreset['filenameTitle']>('sanitized');
  const [presetAutoSubmit, setPresetAutoSubmit] = useState(false);
  const [presetDefaults, setPresetDefaults] = useState<Exclude<IntakeSource, 'unknown'>[]>([]);
  const [selectedPresetIds, setSelectedPresetIds] = useState<Record<string, string | undefined>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const autoSubmitPrompts = useRef(new Set<string>());
  const {
    canUpload: uploadAllowed,
    canAssignOwner: ownerAssignmentAllowed,
    canQuickCreate,
  } =
    intakePermissionState(creationCapabilities);
  const rejectionBatch = useMemo(() => intakeRejectionBatches.find((notice) => (
    notice.batchId === batchId && notice.profileId === activeProfile?.id
  )), [activeProfile?.id, batchId, intakeRejectionBatches]);

  function chooseOtherFiles() {
    if (rejectionBatch) dismissIntakeRejectionBatch(rejectionBatch.batchId);
    router.replace('/scan');
  }

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (!selectedId && batch[0]) setSelectedId(batch[0].id);
      setDrafts((current) => {
        const next = { ...current };
        batch.forEach((task) => {
          if (!next[task.id] && task.metadata) next[task.id] = task.metadata;
        });
        return next;
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [batch, selectedId]);

  useEffect(() => {
    const changed = batch.filter((task) => {
      const metadata = drafts[task.id];
      if (!metadata) return false;
      const presetId = selectedPresetIds[task.id] ?? task.presetId;
      return JSON.stringify(metadata) !== JSON.stringify(task.metadata)
        || presetId !== task.presetId;
    });
    if (!changed.length) return;
    const timer = setTimeout(() => {
      void Promise.all(changed.map((task) => updateUploadTask(
        task.id,
        drafts[task.id],
        selectedPresetIds[task.id] ?? task.presetId,
      ))).catch((nextError) => {
        setError(presentRuntimeError(nextError, t('intake.submitError')));
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [batch, drafts, selectedPresetIds, t, updateUploadTask]);

  const selected = batch.find((task) => task.id === selectedId) ?? batch[0];
  const draft = selected ? drafts[selected.id] ?? selected.metadata : undefined;
  const [appliedDetails, setAppliedDetails] = useState<Record<string, UploadBatchPrefill>>({});
  const [expiredAt, setExpiredAt] = useState(0);
  const previous = useMemo(() => activeProfile && previousUploadDetails(
    tasks, activeProfile.id, appSessionStartedAt,
  ), [activeProfile, tasks]);
  const expiresAt = previous?.expiresAt;
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(() => setExpiredAt(expiresAt), Math.max(0, expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [expiresAt]);
  const applied = selected && appliedDetails[selected.id];
  const offered = previous && previous.expiresAt > expiredAt && draft
    ? availableUploadDetails(previous.metadata, draft, catalog)
    : {};
  const detailFields = Object.keys(applied ?? offered) as (keyof UploadBatchPrefill)[];

  const activeUploadPresets = useMemo(
    () => uploadPresets.filter((preset) => preset.profileId === activeProfile?.id),
    [activeProfile?.id, uploadPresets],
  );
  const effectivePresetId = selected
    ? selectedPresetIds[selected.id] ?? selected.presetId
    : undefined;
  const selectedPreset = activeUploadPresets.find((preset) => preset.id === effectivePresetId);

  useEffect(() => {
    if (!batch.length || batch.some((task) => task.stage !== 'preparing')) return;
    const presetId = batch[0].presetId;
    if (!presetId || batch.some((task) => task.presetId !== presetId)) return;
    const preset = activeUploadPresets.find((candidate) => candidate.id === presetId);
    const source = batch[0].source;
    if (source === 'unknown' || !preset?.autoSubmit || !preset.defaultFor?.includes(source)) return;
    const promptKey = `${batch[0].batchId ?? batch[0].id}:${preset.id}`;
    if (autoSubmitPrompts.current.has(promptKey)) return;
    autoSubmitPrompts.current.add(promptKey);
    Alert.alert(t('intake.autoSubmitConfirmTitle'), t('intake.autoSubmitConfirmBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: batch.length === 1
          ? t('intake.queueOne')
          : t('intake.queueMany', { count: formatNumber(batch.length) }),
        onPress: () => {
          setBusy(true);
          void submitUploadTasks(batch.map((task) => task.id))
            .then(() => router.replace('/tasks'))
            .catch((nextError) => setError(
              presentRuntimeError(nextError, t('intake.submitError')),
            ))
            .finally(() => setBusy(false));
        },
      },
    ]);
  }, [activeUploadPresets, batch, formatNumber, router, submitUploadTasks, t]);
  const presetProvenance = (() => {
    if (!selected || !draft || !selectedPreset) return null;
    const sanitizedTitle = sanitizeIntakeFilename(selected.originalName ?? '')
      .replace(/\.[^.]+$/, '');
    const selectedThisSession = Object.prototype.hasOwnProperty.call(selectedPresetIds, selected.id);
    const inherited = applyUploadPreset(
      defaultUploadMetadataDraft(sanitizedTitle),
      selectedPreset,
      {
        originalName: selected.originalName ?? '',
        lastUsedDate: lastUsedCreatedDateForPreset(
          tasks.filter((task) => task.id !== selected.id),
          selectedPreset.id,
        ),
        today: selectedThisSession
          ? new Date().toISOString().slice(0, 10)
          : selected.createdAt.slice(0, 10),
      },
    );
    return uploadMetadataFieldProvenance(draft, inherited);
  })();

  const attachedPresetError = (() => {
    if (!selected?.presetId) return null;
    const preset = activeUploadPresets.find((item) => item.id === selected.presetId);
    if (!preset) {
      return t('intake.missingPreset');
    }
    const stale = stalePresetReferences(preset, catalog);
    return stale.length
      ? t('intake.repairPreset', { references: formatList(stale.map(String)) })
      : null;
  })();
  const displayedError = error ?? attachedPresetError;
  const hasExtraValues = draft && (draft.storagePath.state !== 'unset' || draft.owner.state !== 'unset'
    || draft.workflow.state !== 'unset' || draft.customFields.length > 0);

  function updateSelected(next: UploadMetadataDraft) {
    setCopied(false);
    setError(null);
    if (!selected) return;
    setDrafts((current) => ({ ...current, [selected.id]: next }));
  }

  function applyToAll() {
    if (!draft) return;
    setDrafts((current) => Object.fromEntries(batch.map((task) => {
      const existing = current[task.id] ?? task.metadata!;
      return [task.id, {
        ...draft,
        title: existing.title,
        archiveSerialNumber: existing.archiveSerialNumber,
      }];
    })));
    setCopied(true);
    void hapticFeedback('medium');
  }

  function selectPreset(preset: UploadPreset, allowAutoSubmit = true) {
    if (!activeProfile || preset.profileId !== activeProfile.id) {
      setError(t('intake.otherProfile'));
      return;
    }
    const stale = stalePresetReferences(preset, catalog);
    if (stale.length) {
      setError(t('intake.repairPreset', { references: formatList(stale.map(String)) }));
      return;
    }
    if (!selected || !draft) return;
    const next = {
      ...applyUploadPreset(draft, preset, {
        originalName: selected.originalName ?? '',
        lastUsedDate: lastUsedCreatedDateForPreset(
          tasks.filter((task) => task.id !== selected.id),
          preset.id,
        ),
      }),
      archiveSerialNumber: draft.archiveSerialNumber,
    };
    const issues = validateUploadMetadata(next, { catalog });
    if (issues.length) {
      setError(issues.map((issue) => issue.message).join(' '));
      return;
    }
    setDrafts((current) => ({ ...current, [selected.id]: next }));
    setCopied(false);
    setSelectedPresetIds((current) => ({ ...current, [selected.id]: preset.id }));
    setError(null);
    if (preset.autoSubmit && allowAutoSubmit) {
      autoSubmitPrompts.current.add(`${selected.batchId ?? selected.id}:${preset.id}`);
      Alert.alert(t('intake.autoSubmitConfirmTitle'), t('intake.autoSubmitConfirmBody'), [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('intake.queueOne'),
          onPress: () => {
            setBusy(true);
            void updateUploadTask(selected.id, next, preset.id)
              .then(() => submitUploadTasks([selected.id]))
              .then(() => router.replace('/tasks'))
              .catch((nextError) => setError(
                presentRuntimeError(nextError, t('intake.submitError')),
              ))
              .finally(() => setBusy(false));
          },
        },
      ]);
    }
  }

  function editPreset(preset: UploadPreset) {
    selectPreset(preset, false);
    setPresetOpen(true);
    setEditingPresetId(preset.id);
    setPresetName(preset.name);
    setPresetCreatedDate(preset.createdDateBehavior);
    setPresetFilenameTitle(preset.filenameTitle);
    setPresetAutoSubmit(preset.autoSubmit);
    setPresetDefaults(preset.defaultFor ?? []);
  }

  function resetPresetEditor() {
    setPresetOpen(false);
    setEditingPresetId(null);
    setPresetName('');
    setPresetCreatedDate('paperless');
    setPresetFilenameTitle('sanitized');
    setPresetAutoSubmit(false);
    setPresetDefaults([]);
  }

  async function savePreset(duplicate?: UploadPreset) {
    if (!activeProfile || (!draft && !duplicate)) return;
    const existing = editingPresetId
      ? activeUploadPresets.find((preset) => preset.id === editingPresetId)
      : undefined;
    const name = (duplicate ? t('intake.presetCopy', { name: duplicate.name }) : presetName).trim();
    if (!name) {
      setError(t('intake.presetNameError'));
      return;
    }
    const metadata = duplicate?.metadata ?? draft!;
    const issues = validateUploadMetadata(metadata, { catalog });
    if (issues.length) {
      setError(issues.map((issue) => issue.message).join(' '));
      return;
    }
    const now = new Date().toISOString();
    try {
      await saveUploadPreset({
        schemaVersion: UPLOAD_PRESET_SCHEMA_VERSION,
        id: duplicate || !existing
          ? globalThis.crypto?.randomUUID?.() ?? `preset-${Date.now()}`
          : existing.id,
        profileId: activeProfile.id,
        name,
        icon: duplicate?.icon ?? existing?.icon,
        color: duplicate?.color ?? existing?.color,
        createdDateBehavior: duplicate?.createdDateBehavior ?? presetCreatedDate,
        metadata,
        filenameTitle: duplicate?.filenameTitle ?? presetFilenameTitle,
        autoSubmit: duplicate?.autoSubmit ?? presetAutoSubmit,
        defaultFor: duplicate?.defaultFor ?? presetDefaults,
        createdAt: duplicate ? now : existing?.createdAt ?? now,
        updatedAt: now,
      });
      if (!duplicate) resetPresetEditor();
      setError(null);
      await hapticFeedback('confirm');
    } catch (nextError) {
      setError(presentRuntimeError(nextError, t('intake.submitError')));
      await hapticFeedback('error');
    }
  }

  function confirmDeletePreset(preset: UploadPreset) {
    Alert.alert(t('intake.deletePreset', { name: preset.name }), preset.name, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: () => {
          void deleteUploadPreset(preset.id).catch((nextError) => setError(
            presentRuntimeError(nextError, t('intake.submitError')),
          ));
        },
      },
    ]);
  }

  async function submit() {
    if (!batch.length || busy || !uploadAllowed) return;
    Keyboard.dismiss();
    for (const task of batch) {
      const metadata = drafts[task.id] ?? task.metadata!;
      const issues = validateUploadMetadata(metadata, { catalog });
      if (issues.length) {
        setShowDetails(true);
        setSelectedId(task.id);
        setError(`${task.originalName ?? t('intake.documentFallback')}: ${issues.map((issue) => issue.message).join(' ')}`);
        await hapticFeedback('error');
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      for (const task of batch) {
        await updateUploadTask(
          task.id,
          drafts[task.id] ?? task.metadata!,
          selectedPresetIds[task.id] ?? task.presetId,
        );
      }
      await submitUploadTasks(batch.map((task) => task.id));
      await hapticFeedback('confirm');
      router.replace('/tasks');
    } catch (nextError) {
      setError(presentRuntimeError(nextError, t('intake.submitError')));
      await hapticFeedback('error');
    } finally {
      setBusy(false);
    }
  }

  if (!selected || !draft) {
    return (
      <SafeAreaView edges={['top']} style={styles.root}>
        <ScreenHeader title={t('intake.review')} backLabel={t('intake.back')} onBack={router.back} subtitle={activeProfile?.displayName} />
        <ScrollView contentContainerStyle={styles.content}>
          {!!rejectionBatch ? (
            <IntakeRejectionList
              acceptedCount={rejectionBatch.acceptedCount}
              items={rejectionBatch.items}
              onChooseMore={chooseOtherFiles}
              onDismiss={() => dismissIntakeRejectionBatch(rejectionBatch.batchId)}
            />
          ) : (
            <View style={styles.empty}>
              <Text style={styles.title}>{t('intake.noDrafts')}</Text>
              <Text style={styles.help}>{t('intake.noDraftsCopy')}</Text>
              <Pressable onPress={() => router.replace('/scan')} style={styles.primaryButton}>
                <Text style={styles.primaryText}>{t('intake.addDocuments')}</Text>
              </Pressable>
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <ScreenHeader title={t('intake.review')} backLabel={t('intake.back')} onBack={router.back} subtitle={activeProfile?.displayName} />
      <ScrollView
        automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
        contentContainerStyle={styles.content}
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        keyboardShouldPersistTaps="handled">
        {!!rejectionBatch && (
          <IntakeRejectionList
            acceptedCount={rejectionBatch.acceptedCount}
            items={rejectionBatch.items}
            onChooseMore={chooseOtherFiles}
            onDismiss={() => dismissIntakeRejectionBatch(rejectionBatch.batchId)}
          />
        )}
        {batch.length > 1 && (
          <>
            <Text style={styles.sectionTitle}>
              {t('intake.independentDocuments', { count: formatNumber(batch.length) })}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.fileTabs}>
              {batch.map((task, index) => (
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: task.id === selected.id }}
                  key={task.id}
                  onPress={() => { setSelectedId(task.id); setCopied(false); setError(null); }}
                  style={[styles.fileTab, task.id === selected.id && styles.fileTabSelected]}>
                  <Text numberOfLines={1} style={[
                    styles.fileTabText,
                    task.id === selected.id && styles.fileTabTextSelected,
                  ]}>
                    {formatNumber(index + 1)}. {task.originalName}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable onPress={applyToAll} style={styles.secondaryButton}>
              {copied ? <Check color={palette.limeDark} size={18} /> : <Copy color={palette.ink} size={16} />}
              <Text accessibilityLiveRegion="polite" style={styles.secondaryText}>{t(copied ? 'intake.appliedAll' : 'intake.applyAll')}</Text>
            </Pressable>
            <Text style={styles.help}>{t('intake.perFileCopy')}</Text>
          </>
        )}

        {uploadAllowed && selected.stage === 'preparing' && selected.profileId === activeProfile?.id && detailFields.length > 0 && (
          <View style={styles.previousDetails}>
            <View style={styles.headerCopy}>
              <Text style={styles.sectionTitle}>{t(applied ? 'intake.detailsApplied' : 'intake.previousDetails')}</Text>
              <Text style={styles.help}>
                {formatList(detailFields.map(field => t(uploadFieldLabelKeys[field])))}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              style={styles.detailsAction}
              onPress={() => {
                if (applied) {
                  updateSelected(undoUploadDetails(draft, applied));
                  setAppliedDetails(current => {
                    const next = { ...current };
                    delete next[selected.id];
                    return next;
                  });
                } else {
                  if (!previous || previous.expiresAt <= Date.now()) return;
                  updateSelected({ ...draft, ...offered });
                  setAppliedDetails(current => ({ ...current, [selected.id]: offered }));
                }
                void hapticFeedback('selection');
              }}>
              {applied ? <RotateCcw color={palette.ink} size={16} /> : <Copy color={palette.ink} size={16} />}
              <Text style={styles.secondaryText}>{t(applied ? 'intake.undoDetails' : 'intake.useDetails')}</Text>
            </Pressable>
          </View>
        )}

        {!!activeUploadPresets.length && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>{t('intake.presets')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {activeUploadPresets.map((preset) => (
                <View key={preset.id} style={styles.presetGroup}>
                  <Pressable
                    accessibilityState={{ selected: effectivePresetId === preset.id }}
                    onPress={() => selectPreset(preset)}
                    style={[styles.chip, effectivePresetId === preset.id && styles.chipSelected]}>
                    <Text style={[
                      styles.chipText,
                      effectivePresetId === preset.id && styles.chipTextSelected,
                    ]}>
                      {preset.name}
                    </Text>
                  </Pressable>
                  <Pressable accessibilityLabel={t('intake.duplicatePreset', { name: preset.name })} accessibilityRole="button" onPress={() => void savePreset(preset)} style={styles.presetIconButton}>
                    <Copy color={palette.muted} size={15} />
                  </Pressable>
                  <Pressable accessibilityLabel={t('intake.editPreset', { name: preset.name })} accessibilityRole="button" onPress={() => editPreset(preset)} style={styles.presetIconButton}>
                    <Pencil color={palette.muted} size={15} />
                  </Pressable>
                  <Pressable accessibilityLabel={t('intake.deletePreset', { name: preset.name })} accessibilityRole="button" onPress={() => confirmDeletePreset(preset)} style={styles.presetIconButton}>
                    <Trash2 color={palette.danger} size={15} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
            {!!selectedPreset && !!presetProvenance?.inherited.length && (
              <Text style={styles.help}>
                {t('intake.presetInherited', {
                  name: selectedPreset.name,
                  fields: formatList(presetProvenance.inherited.map((field) => t(uploadFieldLabelKeys[field]))),
                })}
              </Text>
            )}
            {!!presetProvenance?.overridden.length && (
              <Text style={styles.help}>
                {t('intake.presetOverrides', {
                  fields: formatList(presetProvenance.overridden.map((field) => t(uploadFieldLabelKeys[field]))),
                })}
              </Text>
            )}
          </View>
        )}

        <View style={styles.card} key={selected.id}>
          {batch.length === 1 && (
            <View style={styles.filename}>
              <FileText size={18} color={palette.muted} />
              <Text numberOfLines={2} style={styles.filenameText}>{selected.originalName}</Text>
            </View>
          )}
          {!uploadAllowed && (
            <Text accessibilityLiveRegion="polite" style={styles.permissionWarning}>
              {t('intake.uploadPermissionDenied')}
            </Text>
          )}
          <Text style={styles.label}>{t('intake.title')}</Text>
          <TextInput
            accessibilityLabel={t('intake.documentTitle')}
            editable={uploadAllowed}
            onChangeText={(value) => updateSelected(replaceField(draft, 'title', value.trim()
              ? { state: 'value', value }
              : { state: 'unset' }))}
            placeholder={t('intake.paperlessDecide')}
            placeholderTextColor={palette.faint}
            style={styles.input}
            value={titleValue(draft)}
          />
          <View style={styles.twoColumns}>
            <View style={styles.column}>
              <Text style={styles.label}>{t('intake.createdDate')}</Text>
              <TextInput
                accessibilityLabel={t('intake.createdDateAccessibility')}
                editable={uploadAllowed}
                autoCapitalize="none"
                keyboardType="numbers-and-punctuation"
                onChangeText={(value) => updateSelected(replaceField(draft, 'created', value
                  ? { state: 'value', value }
                  : { state: 'unset' }))}
                placeholder={t('intake.datePlaceholder')}
                placeholderTextColor={palette.faint}
                style={styles.input}
                value={dateValue(draft)}
              />
            </View>
            <View style={styles.column}>
              <Text style={styles.label}>{t('intake.archiveSerial')}</Text>
              <TextInput
                accessibilityLabel={t('intake.archiveSerial')}
                editable={uploadAllowed}
                keyboardType="number-pad"
                onChangeText={(value) => updateSelected(replaceField(draft, 'archiveSerialNumber', value
                  ? { state: 'value', value: Number(value) }
                  : { state: 'unset' }))}
                placeholder={t('intake.automatic')}
                placeholderTextColor={palette.faint}
                style={styles.input}
                value={asnValue(draft)}
              />
            </View>
          </View>
          <View>
            <OptionPicker disabled={!uploadAllowed} label={t('intake.correspondent')} options={catalog.correspondents} quickCreate={canQuickCreate.correspondent && uploadAllowed ? (name) => createCatalogOption('correspondent', name) : undefined} value={draft.correspondent} onChange={(value) => updateSelected(replaceField(draft, 'correspondent', value))} />
            <OptionPicker disabled={!uploadAllowed} label={t('intake.documentType')} options={catalog.documentTypes} quickCreate={canQuickCreate.documentType && uploadAllowed ? (name) => createCatalogOption('documentType', name) : undefined} value={draft.documentType} onChange={(value) => updateSelected(replaceField(draft, 'documentType', value))} />
            <OptionPicker
              multiple
              disabled={!uploadAllowed}
              label={t('intake.tags')}
              options={catalog.tags}
              quickCreate={canQuickCreate.tag && uploadAllowed ? (name) => createCatalogOption('tag', name) : undefined}
              value={draft.tags}
              onChange={(value) => updateSelected(replaceField(draft, 'tags', value))}
            />
          </View>
          <Pressable
            accessibilityState={{ expanded: showDetails }}
            onPress={() => setShowDetails((value) => !value)}
            style={styles.disclosure}>
            <Text style={styles.disclosureText}>{t('intake.more')}</Text>
            {!showDetails && hasExtraValues && <Check size={17} color={palette.limeDark} />}
            {showDetails ? <ChevronDown size={19} color={palette.limeDark} /> : <ChevronRight size={19} color={palette.limeDark} />}
          </Pressable>
          {showDetails && (
            <View>
              <OptionPicker disabled={!uploadAllowed} label={t('intake.storagePath')} options={catalog.storagePaths} value={draft.storagePath} onChange={(value) => updateSelected(replaceField(draft, 'storagePath', value))} />
              <OptionPicker disabled={!ownerAssignmentAllowed} label={t('intake.owner')} options={catalog.owners} value={draft.owner} onChange={(value) => updateSelected(replaceField(draft, 'owner', value))} />
              {!ownerAssignmentAllowed && uploadAllowed && <Text style={styles.permissionWarning}>{t('intake.ownerPermissionDenied')}</Text>}
              {creationCapabilities.uploadWorkflowOverride === true && !!catalog.workflows?.length && (
                <OptionPicker disabled={!uploadAllowed} label={t('intake.workflow')} options={catalog.workflows} value={draft.workflow} onChange={(value) => updateSelected(replaceField(draft, 'workflow', value))} />
              )}
              {creationCapabilities.uploadWorkflowOverride !== true && draft.workflow.state !== 'unset' && (
                <View style={styles.fieldBlock}>
                  <Text style={styles.permissionWarning}>{t('uploadValidation.workflowUnsupported')}</Text>
                  <Pressable
                    onPress={() => updateSelected(replaceField(draft, 'workflow', { state: 'unset' }))}
                    style={styles.secondaryButton}>
                    <Text style={styles.secondaryText}>{t('intake.unset')}</Text>
                  </Pressable>
                </View>
              )}

              {!!catalog.customFields.length && (
                <View style={styles.customFields}>
                  <Text style={styles.sectionTitle}>{t('intake.customFields')}</Text>
                  {catalog.customFields.map((field) => {
                    const existing = draft.customFields.find((item) => item.fieldId === field.id);
                    const explicit = existing?.value ?? { state: 'unset' as const };
                    const setValue = (value: ExplicitValue<string | number | boolean | number[] | null>) => {
                      const next = draft.customFields.filter((item) => item.fieldId !== field.id);
                      if (value.state !== 'unset') {
                        next.push({
                          fieldId: field.id,
                          fieldRemoteId: field.remoteId,
                          dataType: field.dataType,
                          selectOptionIds: field.selectOptions.map((option) => option.id),
                          defaultCurrency: field.defaultCurrency,
                          value,
                        });
                      }
                      updateSelected({ ...draft, customFields: next });
                    };
                    if (field.dataType === 'boolean') {
                      return (
                        <View key={field.id} style={styles.switchRow}>
                          <View style={styles.switchCopy}>
                            <Text style={styles.label}>{field.name}</Text>
                            <Text style={styles.help}>
                              {explicit.state === 'unset'
                                ? t('intake.paperlessDecides')
                                : explicit.state === 'clear'
                                  ? t('intake.explicitClear')
                                  : t('intake.explicitValue')}
                            </Text>
                          </View>
                          <Pressable disabled={!uploadAllowed} onPress={() => setValue({ state: 'unset' })} style={styles.clearButton}>
                            <Text style={styles.clearText}>{t('intake.unset')}</Text>
                          </Pressable>
                          <Pressable disabled={!uploadAllowed} onPress={() => setValue({ state: 'clear' })} style={styles.clearButton}>
                            <Text style={styles.clearText}>{t('intake.clearValue')}</Text>
                          </Pressable>
                          <Switch
                            disabled={!uploadAllowed}
                            onValueChange={(value) => setValue({ state: 'value', value })}
                            value={explicit.state === 'value' && explicit.value === true}
                          />
                        </View>
                      );
                    }
                    if (field.dataType === 'select') {
                      return (
                        <View key={field.id} style={styles.fieldBlock}>
                          <Text style={styles.label}>{field.name}</Text>
                          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                            <Pressable
                              accessibilityRole="radio"
                              accessibilityState={{ disabled: !uploadAllowed, selected: explicit.state === 'unset' }}
                              disabled={!uploadAllowed}
                              onPress={() => setValue({ state: 'unset' })}
                              style={[styles.chip, explicit.state === 'unset' && styles.chipSelected]}>
                              <Text style={[styles.chipText, explicit.state === 'unset' && styles.chipTextSelected]}>
                                {t('intake.paperlessDecide')}
                              </Text>
                            </Pressable>
                            <Pressable
                              accessibilityRole="radio"
                              accessibilityState={{ disabled: !uploadAllowed, selected: explicit.state === 'clear' }}
                              disabled={!uploadAllowed}
                              onPress={() => setValue({ state: 'clear' })}
                              style={[styles.chip, explicit.state === 'clear' && styles.chipSelected]}>
                              <Text style={[styles.chipText, explicit.state === 'clear' && styles.chipTextSelected]}>
                                {t('intake.clearValue')}
                              </Text>
                            </Pressable>
                            {field.selectOptions.map((option) => {
                              const checked = explicit.state === 'value' && explicit.value === option.id;
                              return (
                                <Pressable
                                  accessibilityRole="radio"
                                  accessibilityState={{ disabled: !uploadAllowed, selected: checked }}
                                  disabled={!uploadAllowed}
                                  key={option.id || '__empty__'}
                                  onPress={() => setValue({ state: 'value', value: option.id })}
                                  style={[styles.chip, checked && styles.chipSelected]}>
                                  <Text style={[styles.chipText, checked && styles.chipTextSelected]}>
                                    {option.label}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </ScrollView>
                        </View>
                      );
                    }
                    return (
                      <View key={field.id} style={styles.fieldBlock}>
                        <Text style={styles.label}>
                          {field.name} · {t(`custom.type.${field.dataType}` as TranslationKey)}
                        </Text>
                        <TextInput
                          accessibilityLabel={field.name}
                          editable={uploadAllowed}
                          multiline={field.dataType === 'longtext'}
                          onChangeText={(value) => {
                            if (!value) return setValue({ state: 'unset' });
                            if (field.dataType === 'integer' || field.dataType === 'float') {
                              return setValue({ state: 'value', value: Number(value) });
                            }
                            if (field.dataType === 'documentlink') {
                              return setValue({
                                state: 'value',
                                value: parseDocumentLinkInput(value),
                              });
                            }
                            setValue({ state: 'value', value });
                          }}
                          placeholder={field.dataType === 'monetary'
                            ? `${field.defaultCurrency ?? 'CHF'}12.30`
                            : t('intake.paperlessDecide')}
                          placeholderTextColor={palette.faint}
                          style={[styles.input, field.dataType === 'longtext' && styles.multiline]}
                          value={explicit.state === 'value'
                            ? Array.isArray(explicit.value) ? formatList(explicit.value.map(String)) : String(explicit.value ?? '')
                            : ''}
                        />
                        <View style={styles.wrappedChips}>
                          <Pressable
                            disabled={!uploadAllowed}
                            onPress={() => setValue({ state: 'unset' })}
                            style={[styles.chip, explicit.state === 'unset' && styles.chipSelected]}>
                            <Text style={[styles.chipText, explicit.state === 'unset' && styles.chipTextSelected]}>
                              {t('intake.unset')}
                            </Text>
                          </Pressable>
                          <Pressable
                            disabled={!uploadAllowed}
                            onPress={() => setValue({ state: 'clear' })}
                            style={[styles.chip, explicit.state === 'clear' && styles.chipSelected]}>
                            <Text style={[styles.chipText, explicit.state === 'clear' && styles.chipTextSelected]}>
                              {t('intake.clearValue')}
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}
        </View>
        <Pressable style={styles.secondaryButton} onPress={() => { Keyboard.dismiss(); setPresetOpen(true); }}>
          <Save color={palette.ink} size={17} />
          <Text style={styles.secondaryText}>{t('intake.saveReusable')}</Text>
        </Pressable>
        <Text style={styles.footerHelp}>{t('intake.unsetCopy')}</Text>
      </ScrollView>
      <SafeAreaView edges={['bottom']} style={styles.footer}>
        <View style={styles.footerBody}>
          {!!displayedError && (
            <ScrollView style={styles.errorArea} keyboardShouldPersistTaps="handled">
              <Text accessibilityLiveRegion="assertive" style={styles.error}>{displayedError}</Text>
            </ScrollView>
          )}
          <Pressable accessibilityState={{ disabled: busy || !uploadAllowed }} disabled={busy || !uploadAllowed} onPress={() => void submit()} style={[styles.primaryButton, !uploadAllowed && styles.disabled]}>
            {busy ? <ActivityIndicator color={palette.accentInk} /> : <Check color={palette.accentInk} size={19} />}
            <Text style={styles.primaryText}>
              {batch.length === 1
                ? t('intake.queueOne')
                : t('intake.queueMany', { count: formatNumber(batch.length) })}
            </Text>
          </Pressable>
        </View>
      </SafeAreaView>
      <KeyboardSheet
        accessibilityLabel={t(editingPresetId ? 'intake.editReusable' : 'intake.saveReusable')}
        title={t(editingPresetId ? 'intake.editReusable' : 'intake.saveReusable')}
        visible={presetOpen}
        onDismiss={resetPresetEditor}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.presetContent}>
          <View style={styles.presetCreate}>
            <TextInput
              accessibilityLabel={t('intake.presetName')}
              onChangeText={setPresetName}
              placeholder={t('intake.presetExample')}
              placeholderTextColor={palette.faint}
              style={[styles.input, styles.presetInput]}
              value={presetName}
            />
          </View>
          <Text style={styles.label}>{t('intake.presetCreatedDate')}</Text>
          <View style={styles.wrappedChips}>
            {(['paperless', 'today', 'last-used'] as const).map((behavior) => (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: presetCreatedDate === behavior }}
                key={behavior}
                onPress={() => setPresetCreatedDate(behavior)}
                style={[styles.chip, presetCreatedDate === behavior && styles.chipSelected]}>
                <Text style={[styles.chipText, presetCreatedDate === behavior && styles.chipTextSelected]}>
                  {t(`intake.dateBehavior.${behavior}` as TranslationKey)}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>{t('intake.presetFilenameTitle')}</Text>
          <View style={styles.wrappedChips}>
            {(['sanitized', 'original', 'blank'] as const).map((behavior) => (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: presetFilenameTitle === behavior }}
                key={behavior}
                onPress={() => setPresetFilenameTitle(behavior)}
                style={[styles.chip, presetFilenameTitle === behavior && styles.chipSelected]}>
                <Text style={[styles.chipText, presetFilenameTitle === behavior && styles.chipTextSelected]}>
                  {t(`intake.filenameTitle.${behavior}` as TranslationKey)}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>{t('intake.defaultEntryPoints')}</Text>
          <View style={styles.wrappedChips}>
            {(['camera', 'picker', 'share'] as const).map((source) => {
              const checked = presetDefaults.includes(source);
              return (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  key={source}
                  onPress={() => setPresetDefaults((current) => checked
                    ? current.filter((item) => item !== source)
                    : [...current, source])}
                  style={[styles.chip, checked && styles.chipSelected]}>
                  {checked && <Check color={palette.accentInk} size={13} />}
                  <Text style={[styles.chipText, checked && styles.chipTextSelected]}>
                    {t(`intake.source.${source}` as TranslationKey)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.switchRow}>
            <View style={styles.switchCopy}>
              <Text style={styles.label}>{t('intake.autoSubmit')}</Text>
              <Text style={styles.help}>{t('intake.autoSubmitCopy')}</Text>
            </View>
            <Switch onValueChange={setPresetAutoSubmit} value={presetAutoSubmit} />
          </View>
          {!!error && <Text accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text>}
        </ScrollView>
        <Pressable onPress={() => void savePreset()} style={[styles.primaryButton, styles.savePresetButton]}>
          <Save color={palette.accentInk} size={18} />
          <Text style={styles.primaryText}>{t('intake.savePreset')}</Text>
        </Pressable>
      </KeyboardSheet>
    </SafeAreaView>
  );
}

const styles = createThemedStyleSheet({
  root: { flex: 1, backgroundColor: palette.canvas },
  filename: { flexDirection: 'row', gap: 9, alignItems: 'center' },
  filenameText: { flex: 1, color: palette.muted, fontSize: 14 },
  picker: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: palette.line, paddingVertical: 10 },
  pickerLabel: { flexShrink: 1, color: palette.ink, fontSize: 16, fontWeight: '500', maxWidth: '43%' },
  pickerValue: { flex: 1, color: palette.muted, fontSize: 14, textAlign: 'right' },
  pickerSelected: { color: palette.limeDark, fontWeight: '500' },
  disclosure: { flexDirection: 'row', gap: 8, minHeight: 44, alignItems: 'center', justifyContent: 'space-between' },
  disclosureText: { flex: 1, color: palette.limeDark, fontSize: 16, fontWeight: '600' },
  footer: { backgroundColor: palette.paper, borderTopWidth: 1, borderTopColor: palette.line },
  errorArea: { maxHeight: 84 },
  footerBody: { paddingHorizontal: 20, paddingVertical: 10, gap: 8, maxWidth: 760, alignSelf: 'center', width: '100%' },
  presetContent: { gap: 14, paddingVertical: 16 },
  headerCopy: { flex: 1 },
  title: { color: palette.ink, fontFamily: fonts.sans, fontSize: 27, fontWeight: '700' },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 20, paddingVertical: 12, gap: 12 },
  card: { padding: 17, borderRadius: radii.lg, backgroundColor: palette.paper, gap: 10, borderWidth: 1, borderColor: palette.line },
  sectionTitle: { color: palette.ink, fontFamily: fonts.sans, fontSize: 16, fontWeight: '600' },
  fileTabs: { gap: 8 },
  fileTab: { minHeight: 44, justifyContent: 'center', maxWidth: 220, paddingHorizontal: 13, paddingVertical: 10, borderRadius: radii.sm, backgroundColor: palette.paper },
  fileTabSelected: { backgroundColor: palette.lime },
  fileTabText: { color: palette.ink, fontFamily: fonts.sans, fontSize: 14, fontWeight: '500' },
  fileTabTextSelected: { color: palette.accentInk },
  fieldBlock: { gap: 7 },
  label: { color: palette.inkSoft, fontFamily: fonts.sans, fontSize: 14, fontWeight: '500' },
  input: { minHeight: 48, color: palette.ink, fontFamily: fonts.sans, fontSize: 16, paddingHorizontal: 13, paddingVertical: 11, borderWidth: 1, borderColor: palette.line, borderRadius: radii.sm, backgroundColor: palette.paperStrong },
  multiline: { minHeight: 92, textAlignVertical: 'top' },
  twoColumns: { flexDirection: 'row', gap: 10 },
  column: { flex: 1, gap: 7 },
  chips: { gap: 8, alignItems: 'center', paddingRight: 8 },
  wrappedChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, borderWidth: 1, borderColor: palette.line, borderRadius: radii.md, backgroundColor: palette.paperStrong },
  chipSelected: { borderColor: palette.limeDark, backgroundColor: palette.lime },
  chipText: { color: palette.ink, fontFamily: fonts.sans, fontSize: 14, fontWeight: '500' },
  chipTextSelected: { color: palette.accentInk },
  presetGroup: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingRight: 5 },
  presetIconButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  presetCreate: { flexDirection: 'row', gap: 8 },
  presetInput: { flex: 1 },
  savePresetButton: { marginVertical: 10 },
  customFields: { gap: 12, paddingTop: 4 },
  switchRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10 },
  switchCopy: { flex: 1 },
  clearButton: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 7 },
  clearText: { color: palette.muted, fontFamily: fonts.sans, fontSize: 13, fontWeight: '500' },
  permissionWarning: { color: palette.danger, fontFamily: fonts.sans, fontSize: 13, lineHeight: 16, fontWeight: '500' },
  disabled: { opacity: 0.45 },
  previousDetails: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: radii.md, backgroundColor: palette.limeSurface },
  detailsAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: radii.md, backgroundColor: palette.paper },
  secondaryButton: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: radii.md, backgroundColor: palette.paper },
  secondaryText: { flexShrink: 1, textAlign: 'center', color: palette.ink, fontFamily: fonts.sans, fontSize: 13, fontWeight: '600' },
  primaryButton: { minHeight: 50, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: radii.md, backgroundColor: palette.lime },
  primaryText: { flexShrink: 1, textAlign: 'center', color: palette.accentInk, fontFamily: fonts.sans, fontSize: 14, fontWeight: '600' },
  help: { color: palette.muted, fontFamily: fonts.sans, fontSize: 14, lineHeight: 17 },
  error: { color: palette.danger, fontFamily: fonts.sans, fontSize: 13, fontWeight: '500', lineHeight: 19 },
  footerHelp: { color: palette.muted, fontFamily: fonts.sans, fontSize: 13, textAlign: 'center' },
  empty: { minHeight: 360, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 28 },
});
