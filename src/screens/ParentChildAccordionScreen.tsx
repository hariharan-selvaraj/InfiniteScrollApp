import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  LayoutAnimation,
  UIManager,
  Platform,
  SafeAreaView,
} from 'react-native';

// NOTE: This file uses plain FlatList to avoid external dependency.
// If you prefer FlashList, swap FlatList imports and props accordingly.

type ParentItem = {
  id: string;
  title: string;
  subtitle?: string;
};

type ChildItem = {
  id: string;
  title: string;
};

// Simulation helpers ---------------------------------------------------------
const SIM_PARENT_PAGE_SIZE = 12;
const SIM_CHILD_PAGE_SIZE = 8;
const SIM_PARENT_MAX_PAGES = 6; // total parents = 72
const SIM_CHILD_MAX_PAGES = 5; // per parent

function makeParent(page: number, idx: number): ParentItem {
  const id = `P-${page}-${idx}`;
  return {id, title: `Category ${id}`, subtitle: `items: ${Math.floor(Math.random() * 100)}`};
}
function makeChild(parentId: string, page: number, idx: number): ChildItem {
  const id = `${parentId}-C-${page}-${idx}`;
  return {id, title: `Item ${id}`};
}

function fetchParentPage(page: number): Promise<{data: ParentItem[]; end: boolean}> {
  return new Promise(resolve => {
    setTimeout(() => {
      if (page > SIM_PARENT_MAX_PAGES) {
        resolve({data: [], end: true});
        return;
      }
      const data = Array.from({length: SIM_PARENT_PAGE_SIZE}, (_, i) => makeParent(page, i + 1));
      resolve({data, end: page >= SIM_PARENT_MAX_PAGES});
    }, 700);
  });
}

function fetchChildPage(parentId: string, page: number): Promise<{data: ChildItem[]; end: boolean}> {
  return new Promise(resolve => {
    setTimeout(() => {
      if (page > SIM_CHILD_MAX_PAGES) {
        resolve({data: [], end: true});
        return;
      }
      // Intentionally create an empty page for a specific parent to demonstrate empty child handling
      if (parentId.endsWith('-3') && page === 2) {
        resolve({data: [], end: true});
        return;
      }
      const data = Array.from({length: SIM_CHILD_PAGE_SIZE}, (_, i) => makeChild(parentId, page, i + 1));
      resolve({data, end: page >= SIM_CHILD_MAX_PAGES});
    }, 650);
  });
}

// Component ------------------------------------------------------------------
export default function ParentChildAccordionScreen() {
  // Android LayoutAnimation enable
  useEffect(() => {
    if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
      // @ts-ignore
      UIManager.setLayoutAnimationEnabledExperimental(true);
    }
  }, []);

  // Parent list states
  const [parents, setParents] = useState<ParentItem[]>([]);
  const [parentPage, setParentPage] = useState(1);
  const [parentLoading, setParentLoading] = useState(false);
  const [parentEnd, setParentEnd] = useState(false);
  const [parentRefreshing, setParentRefreshing] = useState(false);

  // expanded state map
  const [expandedId, setExpandedId] = useState<string | null>(null); // allow only one expanded at a time
  const togglingRef = useRef<Record<string, boolean>>({}); // prevents rapid toggles

  // child state stored in a ref keyed by parentId to avoid causing huge re-renders
  const childStateRef = useRef<Record<
    string,
    {
      data: ChildItem[];
      page: number;
      loading: boolean;
      end: boolean;
      refreshing: boolean;
    }
  >>({});

  // local force update to re-render when child state changes for expanded item
  const [, forceR] = useState(0);
  const bump = () => forceR(x => x + 1);

  // Initial load
  useEffect(() => {
    loadParents(1, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadParents = useCallback(async (page: number, replace = false) => {
    if (parentLoading) return;
    setParentLoading(true);
    try {
      const res = await fetchParentPage(page);
      setParents(prev => (replace ? res.data : [...prev, ...res.data]));
      setParentPage(page);
      setParentEnd(res.end);
    } finally {
      setParentLoading(false);
      setParentRefreshing(false);
    }
  }, [parentLoading]);

  const refreshParents = useCallback(() => {
    setParentRefreshing(true);
    setParentEnd(false);
    loadParents(1, true);
  }, [loadParents]);

  const loadMoreParents = useCallback(() => {
    if (parentLoading || parentEnd) return;
    loadParents(parentPage + 1);
  }, [parentLoading, parentEnd, loadParents, parentPage]);

  // Child data helpers
  const ensureChildState = (parentId: string) => {
    if (!childStateRef.current[parentId]) {
      childStateRef.current[parentId] = {data: [], page: 0, loading: false, end: false, refreshing: false};
    }
    return childStateRef.current[parentId];
  };

  const loadChildPage = async (parentId: string, page: number, replace = false) => {
    const state = ensureChildState(parentId);
    if (state.loading || state.end) return;
    state.loading = true;
    bump();
    try {
      const res = await fetchChildPage(parentId, page);
      state.data = replace ? res.data : [...state.data, ...res.data];
      state.page = page;
      state.end = res.end;
    } finally {
      state.loading = false;
      state.refreshing = false;
      bump();
    }
  };

  const refreshChild = (parentId: string) => {
    const state = ensureChildState(parentId);
    state.refreshing = true;
    state.end = false;
    loadChildPage(parentId, 1, true).catch(() => {});
  };

  const loadMoreChild = (parentId: string) => {
    const state = ensureChildState(parentId);
    if (state.loading || state.end) return;
    loadChildPage(parentId, state.page + 1);
  };

  const toggleExpand = (parentId: string) => {
    // prevent very rapid toggles for same item
    if (togglingRef.current[parentId]) return;
    togglingRef.current[parentId] = true;
    setTimeout(() => (togglingRef.current[parentId] = false), 400);

    // Layout animation
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);

    setExpandedId(prev => {
      const willExpand = prev !== parentId;
      if (willExpand) {
        // if child data not loaded for this parent, fetch first page
        const state = ensureChildState(parentId);
        if (state.data.length === 0 && !state.loading && !state.end) {
          loadChildPage(parentId, 1).catch(() => {});
        }
        return parentId;
      }
      return null; // collapse
    });
  };

  // renderers -----------------------------------------------------------------
  const renderParentItem = useCallback(({item}: {item: ParentItem}) => {
    const isExpanded = expandedId === item.id;
    return (
      <View style={styles.parentCard}>
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => toggleExpand(item.id)}
          style={styles.parentHeader}
        >
          <View>
            <Text style={styles.parentTitle}>{item.title}</Text>
            {item.subtitle ? <Text style={styles.parentSubtitle}>{item.subtitle}</Text> : null}
          </View>

          <Text style={styles.chev}>{isExpanded ? '▲' : '▼'}</Text>
        </TouchableOpacity>

        {/* Expanded area with child list */}
        {isExpanded ? (
          <View style={styles.childContainer}>
            <ChildList parentId={item.id} onEndReached={() => loadMoreChild(item.id)} onRefresh={() => refreshChild(item.id)} />
          </View>
        ) : null}
      </View>
    );
  }, [expandedId]);

  const keyExtractorParent = useCallback((item: ParentItem) => item.id, []);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <Text style={styles.header}>Parent — Child Infinite Accordion</Text>

        <FlatList
          data={parents}
          renderItem={renderParentItem}
          keyExtractor={keyExtractorParent}
          onEndReached={loadMoreParents}
          onEndReachedThreshold={0.4}
          ListFooterComponent={() => (
            <View style={{padding: 12}}>
              {parentLoading && <ActivityIndicator size="small" />}
              {!parentLoading && parentEnd && parents.length > 0 ? <Text style={{textAlign: 'center'}}>— End of list —</Text> : null}
            </View>
          )}
          ListEmptyComponent={() => (
            <View style={styles.emptyBox}>
              {parentLoading ? <ActivityIndicator /> : <Text>No categories available.</Text>}
            </View>
          )}
          refreshing={parentRefreshing}
          onRefresh={refreshParents}
          removeClippedSubviews={true}
          initialNumToRender={8}
          windowSize={11}
        />
      </View>
    </SafeAreaView>
  );

  // ChildList component - defined inside to access child state ref
  function ChildList({parentId, onEndReached, onRefresh}: {parentId: string; onEndReached: () => void; onRefresh: () => void}) {
    const state = ensureChildState(parentId);

    useEffect(() => {
      // If opened and no data, load first page
      if (expandedId === parentId && state.data.length === 0 && !state.loading && !state.end) {
        loadChildPage(parentId, 1).catch(() => {});
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [expandedId]);

    const renderItem = ({item}: {item: ChildItem}) => (
      <View style={styles.childRow}>
        <Text>{item.title}</Text>
      </View>
    );

    const keyExtractor = (i: ChildItem) => i.id;

    return (
      <View style={{minHeight: 60}}>
        {state.data.length === 0 && !state.loading ? (
          <View style={styles.emptyBox}>
            <Text>No data available for this category.</Text>
          </View>
        ) : (
          <FlatList
            data={state.data}
            renderItem={renderItem}
            keyExtractor={keyExtractor}
            style={{maxHeight: 300}}
            onEndReached={() => {
              if (!state.loading && !state.end) onEndReached();
            }}
            onEndReachedThreshold={0.4}
            ListFooterComponent={() => (
              <View style={{padding: 8}}>
                {state.loading && <ActivityIndicator size="small" />}
                {!state.loading && state.end ? <Text style={{textAlign: 'center'}}>— End —</Text> : null}
              </View>
            )}
            refreshing={state.refreshing}
            onRefresh={onRefresh}
            removeClippedSubviews={true}
            initialNumToRender={6}
            windowSize={9}
          />
        )}
      </View>
    );
  }
}

const styles = StyleSheet.create({
  safe: {flex: 1, backgroundColor: '#fff'},
  container: {flex: 1, padding: 12},
  header: {fontSize: 18, fontWeight: '600', marginBottom: 12},
  parentCard: {borderRadius: 8, backgroundColor: '#fafafa', marginBottom: 10, overflow: 'hidden', borderWidth: 1, borderColor: '#eee'},
  parentHeader: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12},
  parentTitle: {fontSize: 16, fontWeight: '600'},
  parentSubtitle: {fontSize: 12, color: '#666'},
  chev: {fontSize: 18, color: '#333'},
  childContainer: {paddingHorizontal: 12, paddingBottom: 12},
  childRow: {paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#eee'},
  emptyBox: {padding: 24, alignItems: 'center', justifyContent: 'center'},
});
