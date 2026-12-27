import { Text, TextInput } from "./ui/Typography";
import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { View, Pressable, ActivityIndicator, Keyboard, StyleSheet, useWindowDimensions } from "react-native";
import { FlashList, type ListRenderItemInfo } from "@shopify/flash-list";
import { Archive, FileText, LayoutGrid, Plus, RotateCcw, Search, X } from "./AppIcons";
import { SwipeAction } from "./SwipeAction";
import { showUndoAlert } from "./AppAlerts";
import Animated, { FadeOut, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { KeyboardAvoidingView, useKeyboardState } from "react-native-keyboard-controller";
import { useRouter, useFocusEffect } from "expo-router";
import { toast } from "sonner-native";
import {
  loadNotesPage,
  restoreNote,
  updateNote,
  type Note,
  type NoteSort,
} from "../lib/notes";
import {
  getNotesPreferences,
  setNotesPreferences,
  type NotesPreferences,
  type NoteViewMode,
} from "../lib/notesPreferences";
import { listDrafts, discardDraft, type DraftSummary } from "../lib/noteDrafts";
import { ConfirmDialog } from "./ConfirmDialog";
import { NoteCard } from "./NoteCard";
import { NoteTypeChooser } from "./NoteTypeChooser";
import { NotesDisplayOptions } from "./NotesDisplayOptions";
import { FormDialog } from "./ui/FormDialog";
import { Button, IconButton } from "./ui/Button";
import { useNavigationBarSpace } from "../lib/navigationBarSpace";
import { useThemeColors } from "../lib/theme";
import { usePageMargins } from "../lib/usePageMargins";
import type { NoteKind } from "../types/notes";

const styles = StyleSheet.create({
  listContent: { paddingTop: 4 },
  gridList: { marginHorizontal: -4 },
  gridInset: { paddingHorizontal: 4 },
});

/** Grows leftwards out of the search button into the header row, so nothing below it moves. */
function HeaderSearchField({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const colors = useThemeColors();
  const progress = useSharedValue(0);
  useEffect(() => { progress.set(withTiming(1, { duration: 220, reduceMotion: ReduceMotion.System })); }, [progress]);
  const grow = useAnimatedStyle(() => ({ width: `${progress.get() * 100}%`, opacity: progress.get() }));
  return <Animated.View exiting={FadeOut.duration(120).reduceMotion(ReduceMotion.System)} style={{ flex: 1, alignItems: "flex-end" }}>
    <Animated.View style={[{ overflow: "hidden" }, grow]}>
      <View className="h-12 flex-row items-center gap-2 rounded-full border border-border bg-surface px-3">
        <Search size={16} color={colors.mutedForeground} />
        <TextInput autoFocus value={value} onChangeText={onChange} returnKeyType="search" placeholder="Search" accessibilityLabel={label}
          placeholderTextColor={colors.mutedForeground} className="h-full min-w-0 flex-1 py-0 text-base text-foreground" />
      </View>
    </Animated.View>
  </Animated.View>;
}

const FILTERS: { kind: NoteKind | undefined; label: string }[] = [
  { kind: undefined, label: "All notes" },
  { kind: "text", label: "Text" },
  { kind: "checklist", label: "Checklists" },
];

type NotesListRow =
  | { type: "section"; key: string; label: string }
  | { type: "note"; key: string; note: Note; first: boolean; last: boolean };

export default function NotesListScreen({ archived = false }: { archived?: boolean }) {
  const router = useRouter();
  const colors = useThemeColors();
  const navigationSpace = useNavigationBarSpace();
  // The + button (56) floats above the bar, so the list also leaves room for it.
  const listContentStyle = useMemo(
    () => [styles.listContent, { paddingBottom: navigationSpace + (archived ? 0 : 68) }],
    [archived, navigationSpace],
  );
  const { width, fontScale } = useWindowDimensions();
  const pageMargins = usePageMargins();
  const [drafts, setDrafts] = useState<DraftSummary[]>([]);
  const [discarding, setDiscarding] = useState<DraftSummary | null>(null);
  const [draftError, setDraftError] = useState("");
  const draftRequest = useRef(0);
  const refreshDrafts = useCallback(async () => {
    const request = ++draftRequest.current;
    try {
      const rows = await listDrafts();
      if (draftRequest.current === request) { setDrafts(rows); setDraftError(""); }
    } catch {
      if (draftRequest.current === request) setDraftError("Could not load recovery drafts.");
    }
  }, []);
  useFocusEffect(useCallback(() => {
    if (!archived) void refreshDrafts();
    return () => { ++draftRequest.current; };
  }, [archived, refreshDrafts]));
  const discard = async () => {
    if (!discarding) return;
    ++draftRequest.current;
    await discardDraft(discarding.draft_key);
    setDrafts(current => current.filter(row => row.draft_key !== discarding.draft_key));
    setDiscarding(null);
  };
  const [notes, setNotes] = useState<Note[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchVisible, setSearchVisible] = useState(false);
  const [viewMode, setViewMode] = useState<NoteViewMode>("grid");
  const [sort, setSort] = useState<NoteSort>("updated");
  const [viewOptionsVisible, setViewOptionsVisible] = useState(false);
  const [displayReady, setDisplayReady] = useState(false);
  const [savingDisplay, setSavingDisplay] = useState(false);
  const displaySavingRef = useRef(false);
  const preferencesRef = useRef<NotesPreferences>({ viewMode: "grid", sort: "updated" });
  const [kindFilter, setKindFilter] = useState<NoteKind | undefined>();
  const kindRef = useRef<NoteKind | undefined>(undefined);
  const keyboardVisible = useKeyboardState(state => state.isVisible);
  const [chooserVisible, setChooserVisible] = useState(false);
  const creationProgress = useSharedValue(0);
  useEffect(() => {
    creationProgress.set(withTiming(chooserVisible ? 1 : 0, {
      duration: 180,
      reduceMotion: ReduceMotion.System,
    }));
  }, [chooserVisible, creationProgress]);
  const creationIconStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${creationProgress.get() * 45}deg` }],
  }));
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeqRef = useRef(0);
  const pagingRef = useRef({ offset: 0, hasMore: false, loading: false });
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const searchRef = useRef("");
  const sortRef = useRef<NoteSort>("updated");

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const load = useCallback(
    async (query: string, nextSort: NoteSort, append = false) => {
      if (append && (pagingRef.current.loading || !pagingRef.current.hasMore)) return;
      const seq = append ? searchSeqRef.current : ++searchSeqRef.current;
      const offset = append ? pagingRef.current.offset : 0;
      pagingRef.current.loading = true;
      setLoading(true);
      setLoadFailed(false);
      try {
        const q = query.trim();
        const result = await loadNotesPage(q, nextSort, offset, 40, archived, kindRef.current);
        if (seq !== searchSeqRef.current) return;
        pagingRef.current = { offset: result.nextOffset, hasMore: result.hasMore, loading: true };
        setNotes((current) => append ? [...current, ...result.notes] : result.notes);
      } catch {
        if (seq !== searchSeqRef.current) return;
        if (!append) {
          setNotes([]);
          pagingRef.current = { offset: 0, hasMore: false, loading: true };
        }
        setLoadFailed(true);
        toast.error("Failed to load data.");
      } finally {
        if (seq === searchSeqRef.current) {
          pagingRef.current.loading = false;
          setLoading(false);
        }
      }
    },
    [archived]
  );

  const debouncedSearch = useCallback(
    (query: string) => {
      ++searchSeqRef.current;
      pagingRef.current = { offset: 0, hasMore: false, loading: false };
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        void load(query, sortRef.current);
      }, 300);
    },
    [load]
  );

  const clearSearch = useCallback(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setSearchQuery("");
    searchRef.current = "";
    void load("", sortRef.current);
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      setDisplayReady(false);
      // Read preferences before the first page, so opening the list does not
      // fetch once with defaults and again with the saved sort.
      void getNotesPreferences().then((preferences) => {
        if (!active) return;
        setViewMode(preferences.viewMode);
        setSort(preferences.sort);
        preferencesRef.current = preferences;
        setDisplayReady(true);
        sortRef.current = preferences.sort;
        void load(searchRef.current, preferences.sort);
      });
      return () => {
        active = false;
        setChooserVisible(false);
        setViewOptionsVisible(false);
        ++searchSeqRef.current;
        if (debounceRef.current) clearTimeout(debounceRef.current);
        pagingRef.current.loading = false;
      };
    }, [load])
  );

  const changeDisplay = async (patch: Partial<NotesPreferences>) => {
    if (!displayReady || displaySavingRef.current) return;
    const previous = preferencesRef.current;
    const next = { ...previous, ...patch };
    if (next.sort === previous.sort && next.viewMode === previous.viewMode) return;
    displaySavingRef.current = true;
    setSavingDisplay(true);
    preferencesRef.current = next;
    setViewMode(next.viewMode);
    setSort(next.sort);
    sortRef.current = next.sort;
    if (next.sort !== previous.sort) {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = null;
      setNotes([]);
      void load(searchRef.current, next.sort);
    }
    try { await setNotesPreferences(next); }
    catch { toast.warning("View settings changed for this session only."); }
    finally { displaySavingRef.current = false; setSavingDisplay(false); }
  };

  const handleNew = useCallback(() => {
    setChooserVisible(current => !current);
  }, []);

  const closeChooser = useCallback(() => setChooserVisible(false), []);

  const handleSelectType = useCallback(
    (kind: NoteKind) => {
      setChooserVisible(false);
      router.push({ pathname: kind === "checklist" ? "/(notes)/checklist" : "/(notes)/editor",
        params: { draftKey: `${kind}:new-${Date.now()}` } });
    },
    [router]
  );

  const handleFilter = (kind: NoteKind | undefined) => {
    if (kindRef.current === kind) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = null;
    kindRef.current = kind;
    setKindFilter(kind);
    setNotes([]);

    void load(searchRef.current, sortRef.current);
  };

  const handleNotePress = useCallback(
    (note: Note) => {

      router.push({
        pathname: note.kind === "checklist" ? "/(notes)/checklist" : "/(notes)/editor",
        params: { id: note.id, returnTab: archived ? "archive" : "index" },
      });
    },
    [router, archived]
  );

  const setArchived = useCallback(async (note: Note, archive: boolean) => {
    if (archive) await updateNote(note.id, { is_archived: true });
    else await restoreNote(note.id);
  }, []);
  const swipeNote = useCallback((note: Note) => {
    void setArchived(note, !archived).then(() => {
      setNotes(current => current.filter(row => row.id !== note.id));
      pagingRef.current.offset = Math.max(0, pagingRef.current.offset - 1);
      showUndoAlert(archived ? "Note restored" : "Note archived", () => {
        void setArchived(note, archived)
          .then(() => load(searchRef.current, sortRef.current))
          .catch(() => toast.error("Could not undo."));
      });
    }).catch(() => toast.error(archived ? "Could not restore the note." : "Could not archive the note."));
  }, [archived, load, setArchived]);

  // Keep a readable column width as the device or its text size changes.
  const layout = viewMode === "grid" && (width - pageMargins.marginLeft - pageMargins.marginRight) / fontScale >= 336 ? "grid" : "list";
  const gridInset = layout === "grid" ? styles.gridInset : undefined;
  const listData = useMemo<NotesListRow[]>(() => {
    const data: NotesListRow[] = [];
    const appendRows = (group: Note[]) => {
      group.forEach((note, i) => data.push({
        type: "note", key: String(note.id), note, first: i === 0, last: i === group.length - 1,
      }));
    };
    const pinned = archived ? [] : notes.filter(note => note.is_pinned);
    if (pinned.length) {
      data.push({ type: "section", key: "section-pinned", label: "Pinned" });
      appendRows(pinned);
      if (pinned.length < notes.length) {
        data.push({ type: "section", key: "section-other", label: "Others" });
        appendRows(notes.filter(note => !note.is_pinned));
      }
    } else {
      appendRows(notes);
    }
    return data;
  }, [archived, notes]);

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<NotesListRow>) => {
      if (item.type === "section") {
        return (
          <Text
            accessibilityRole="header"
            style={gridInset}
            className="mb-2 text-label-medium font-semibold text-muted-foreground"
          >
            {item.label}
          </Text>
        );
      }
      return (
        <View style={gridInset}>
          {/* A note with an unsaved draft stays put: archived notes are read-only. */}
          <SwipeAction key={item.note.id} label={archived ? "Restore" : "Archive"} icon={archived ? RotateCcw : Archive}
            disabled={drafts.some(draft => draft.note_id === item.note.id)} onSwipe={() => swipeNote(item.note)}
            className={layout === "grid" || item.last ? "mb-3 rounded-[24px]" : ""}>
            <NoteCard note={item.note} layout={layout} first={item.first} last={item.last} onPress={handleNotePress} />
          </SwipeAction>
        </View>
      );
    },
    [handleNotePress, layout, gridInset, archived, drafts, swipeNote]
  );

  const listEmpty = useMemo(
    () => (
      <View className="items-center gap-2.5 rounded-[24px] border border-border bg-surface px-4 py-8">
        {archived ? <Archive size={28} color={colors.mutedForeground} /> : <FileText size={28} color={colors.mutedForeground} />}
        <Text className="text-sm text-muted-foreground">
          {searchQuery || kindFilter ? "No notes found" : (archived ? "No archived notes" : "No notes yet")}
        </Text>
        {archived && !searchQuery && !kindFilter && <Text className="text-center text-xs text-muted-foreground">Archive a note from its ⋯ menu to keep it out of your list without deleting it.</Text>}
      </View>
    ),
    [archived, colors.mutedForeground, searchQuery, kindFilter]
  );

  return (
    <KeyboardAvoidingView className="flex-1 bg-background" behavior="padding" automaticOffset style={pageMargins}>
      <View className="gap-3 pb-3 pt-4">
        <View className="min-h-[48px] flex-row items-center gap-1">
          <Text accessibilityRole="header" className={`${searchVisible ? "shrink" : "flex-1"} min-w-0 text-2xl font-semibold text-foreground`}>
            {archived ? "Archive" : "My Notes"}
          </Text>
          {searchVisible && <HeaderSearchField value={searchQuery} label={archived ? "Search archive" : "Search notes"}
            onChange={(v) => { setSearchQuery(v); searchRef.current = v; debouncedSearch(v); }} />}
          <IconButton icon={searchVisible ? X : Search} selected={searchVisible}
            accessibilityLabel={searchVisible ? "Close search" : archived ? "Search archive" : "Search notes"}
            accessibilityState={{ expanded: searchVisible }} className="border border-border bg-surface"
            onPress={() => {
              setChooserVisible(false);
              if (searchVisible) { Keyboard.dismiss(); clearSearch(); }
              setSearchVisible(!searchVisible);
            }} />
          <IconButton icon={LayoutGrid} onPress={() => { Keyboard.dismiss(); setChooserVisible(false); setViewOptionsVisible(true); }}
            className="border border-border bg-surface" accessibilityLabel="View options"
            accessibilityHint="Change layout and sort order" accessibilityState={{ expanded: viewOptionsVisible }} />
        </View>

        {/* Filters only help once there is something to sort through; an active filter stays visible so it can be cleared. */}
        {(kindFilter !== undefined || notes.length >= 6) && <View className="flex-row flex-wrap gap-2">
          {FILTERS.map(option => (
            <Pressable key={option.kind ?? "all"} onPress={() => handleFilter(option.kind)}
              accessibilityRole="button" accessibilityLabel={option.label} accessibilityState={{ selected: kindFilter === option.kind }}
              className={`min-h-[48px] max-w-full justify-center rounded-full border px-3.5 py-2 active:opacity-70 ${kindFilter === option.kind ? "border-transparent bg-secondary-container" : "border-border bg-surface"}`}>
              <Text className={`shrink text-center text-label-medium ${kindFilter === option.kind ? "font-semibold text-on-secondary-container" : "font-medium text-muted-foreground"}`}>{option.label}</Text>
            </Pressable>
          ))}
        </View>}
      </View>

      <View className="flex-1" style={layout === "grid" ? styles.gridList : undefined}>
        <FlashList
          key={layout}
          masonry={layout === "grid"}
          numColumns={layout === "grid" ? 2 : 1}
          optimizeItemArrangement
          overrideItemLayout={(cell, item, _index, columns) => { cell.span = item.type === "section" ? columns : 1; }}
          getItemType={item => item.type}
          data={listData}
          keyExtractor={(item) => item.key}
          renderItem={renderItem}
          ListHeaderComponentStyle={gridInset}
          ListFooterComponentStyle={gridInset}
          ListHeaderComponent={archived ? (notes.length > 0 ? <Text className="mb-3 text-sm text-muted-foreground">Archived notes stay here. Open one and choose Restore from ⋯ to move it back.</Text> : undefined) : <>
            {draftError && <Button variant="secondary" label={draftError + " Retry"} onPress={() => { void refreshDrafts(); }} />}
            {drafts.map(row => <View key={row.draft_key} className="mb-3 gap-2 rounded-[24px] border border-border bg-surface p-4">
              <Text accessibilityRole="header" className="text-base font-semibold text-foreground">
                {row.title || (row.kind === "text" ? "Untitled note" : "Untitled checklist")}
              </Text>
              <Text className="text-sm text-muted-foreground">Unsaved draft</Text>
              <View className="flex-row flex-wrap gap-2">
                <Button label="Resume draft" onPress={() => router.push({ pathname: row.kind === "text" ? "/(notes)/editor" : "/(notes)/checklist",
                  params: row.note_id ? { id: String(row.note_id) } : { draftKey: row.draft_key } })} />
                <Button label="Discard" variant="text" onPress={() => setDiscarding(row)} />
              </View>
            </View>)}
          </>}
          ListEmptyComponent={loading ? <ActivityIndicator className="py-12" color={colors.primary} accessibilityLabel="Loading…" /> : loadFailed ? (
            <Button label="Retry" variant="secondary" onPress={() => { void load(searchRef.current, sortRef.current); }} />
          ) : <View style={gridInset}>{listEmpty}</View>}
          onEndReached={() => { if (!loadFailed) void load(searchRef.current, sortRef.current, true); }}
          onEndReachedThreshold={0.5}
          ListFooterComponent={notes.length > 0 && loading ? <ActivityIndicator className="py-4" color={colors.primary} accessibilityLabel="Loading…" /> : notes.length > 0 && loadFailed ? (
            <Button label="Retry" variant="secondary" onPress={() => { void load(searchRef.current, sortRef.current, true); }} />
          ) : undefined}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={listContentStyle}
        />
      </View>

      <ConfirmDialog visible={discarding !== null} destructive title="Discard draft?"
        message={discarding?.note_id ? "Discard these edits and keep the saved note?" : "Discard this unsaved draft and its attachments?"}
        confirmLabel="Discard" cancelLabel="Keep draft" onConfirm={discard} onClose={() => setDiscarding(null)} />

      <FormDialog visible={viewOptionsVisible} title="View options" onClose={() => setViewOptionsVisible(false)}>
        <NotesDisplayOptions preferences={{ viewMode, sort }} disabled={!displayReady || savingDisplay}
          onChange={patch => { void changeDisplay(patch); }} />
      </FormDialog>

      {/* Dim the notes so the two choices don't sit on top of cards. */}
      {!archived && !keyboardVisible && chooserVisible && <Pressable
        onPress={closeChooser} accessible={false} style={StyleSheet.absoluteFill} className="bg-black/30" />}

      {!archived && !keyboardVisible && <View pointerEvents="box-none" className="absolute inset-x-0" style={{ bottom: navigationSpace }}>
        <NoteTypeChooser
          visible={chooserVisible}
          onClose={closeChooser}
          onSelect={handleSelectType}
        />
        <Pressable onPress={handleNew} className="h-14 w-14 self-end items-center justify-center rounded-full bg-primary active:opacity-80"
          accessibilityRole="button"
          accessibilityState={{ expanded: chooserVisible }} accessibilityLabel={chooserVisible ? "Cancel" : "New Note"}>
          <Animated.View style={creationIconStyle}>
            <Plus size={24} color={colors.primaryForeground} />
          </Animated.View>
        </Pressable>
      </View>}
    </KeyboardAvoidingView>
  );
}
