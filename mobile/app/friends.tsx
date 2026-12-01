import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, FlatList, Image, StyleSheet,
  ActivityIndicator, TouchableOpacity, Platform, Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, Users, UserCheck, UserX, UserMinus } from 'lucide-react-native';
import { Colors, Spacing, FontSize, BorderRadius, Shadow } from '@/constants/theme';
import { friendsApi, Friend, FriendRequest } from '@/services/api';

export default function FriendsScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<'friends' | 'requests'>('friends');
  const [friends, setFriends] = useState<Friend[]>([]);
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [friendsList, requestList] = await Promise.all([
        friendsApi.list(),
        friendsApi.getRequests(),
      ]);
      setFriends(friendsList);
      setRequests(requestList);
    } catch {
      setFriends([]);
      setRequests([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleAccept = async (req: FriendRequest) => {
    setBusyId(req.id);
    try {
      await friendsApi.accept(req.id);
      setRequests((prev) => prev.filter((r) => r.id !== req.id));
      load();
    } catch {
      Alert.alert('오류', '요청 수락에 실패했습니다.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (req: FriendRequest) => {
    setBusyId(req.id);
    try {
      await friendsApi.remove(req.id);
      setRequests((prev) => prev.filter((r) => r.id !== req.id));
    } catch {
      Alert.alert('오류', '요청 거절에 실패했습니다.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveFriend = (friend: Friend) => {
    Alert.alert('친구 끊기', `${friend.friend_name}님과 친구를 끊으시겠습니까?`, [
      { text: '취소', style: 'cancel' },
      {
        text: '확인', style: 'destructive',
        onPress: async () => {
          setBusyId(friend.id);
          try {
            await friendsApi.remove(friend.id);
            setFriends((prev) => prev.filter((f) => f.id !== friend.id));
          } catch {
            Alert.alert('오류', '친구 끊기에 실패했습니다.');
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={20} color={Colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>친구</Text>
      </View>

      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'friends' && styles.tabBtnActive]}
          onPress={() => setTab('friends')}
        >
          <Text style={[styles.tabText, tab === 'friends' && styles.tabTextActive]}>
            친구 {friends.length > 0 ? friends.length : ''}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'requests' && styles.tabBtnActive]}
          onPress={() => setTab('requests')}
        >
          <Text style={[styles.tabText, tab === 'requests' && styles.tabTextActive]}>
            받은 요청 {requests.length > 0 ? requests.length : ''}
          </Text>
        </TouchableOpacity>
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </View>
      ) : tab === 'friends' ? (
        <FlatList
          data={friends}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.center}>
              <Users size={40} color={Colors.border} />
              <Text style={styles.emptyText}>아직 친구가 없습니다.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.row}>
              {item.friend_image ? (
                <Image source={{ uri: item.friend_image }} style={styles.avatar} />
              ) : (
                <View style={[styles.avatar, styles.avatarPlaceholder]}>
                  <Text style={styles.avatarText}>{item.friend_name[0]}</Text>
                </View>
              )}
              <Text style={styles.name} numberOfLines={1}>{item.friend_name}</Text>
              <TouchableOpacity
                style={styles.iconBtn}
                onPress={() => handleRemoveFriend(item)}
                disabled={busyId === item.id}
              >
                {busyId === item.id
                  ? <ActivityIndicator size="small" color={Colors.textMuted} />
                  : <UserMinus size={16} color={Colors.textMuted} />}
              </TouchableOpacity>
            </View>
          )}
        />
      ) : (
        <FlatList
          data={requests}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.center}>
              <Users size={40} color={Colors.border} />
              <Text style={styles.emptyText}>받은 친구 요청이 없습니다.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.row}>
              {item.requester_image ? (
                <Image source={{ uri: item.requester_image }} style={styles.avatar} />
              ) : (
                <View style={[styles.avatar, styles.avatarPlaceholder]}>
                  <Text style={styles.avatarText}>{item.requester_name[0]}</Text>
                </View>
              )}
              <Text style={styles.name} numberOfLines={1}>{item.requester_name}</Text>
              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={[styles.iconBtn, styles.acceptBtn]}
                  onPress={() => handleAccept(item)}
                  disabled={busyId === item.id}
                >
                  {busyId === item.id
                    ? <ActivityIndicator size="small" color={Colors.primary} />
                    : <UserCheck size={16} color={Colors.primary} />}
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.iconBtn, styles.rejectBtn]}
                  onPress={() => handleReject(item)}
                  disabled={busyId === item.id}
                >
                  <UserX size={16} color={Colors.error} />
                </TouchableOpacity>
              </View>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
    paddingTop: Platform.OS === 'ios' ? 16 : Spacing.sm,
    backgroundColor: Colors.background,
  },
  backBtn: { padding: 8 },
  headerTitle: { fontSize: FontSize.md, fontWeight: '800', color: Colors.text },

  tabBar: {
    flexDirection: 'row', margin: Spacing.md, gap: 4,
    backgroundColor: Colors.surfaceAlt, borderRadius: BorderRadius.md, padding: 4,
  },
  tabBtn: { flex: 1, paddingVertical: 8, borderRadius: BorderRadius.sm, alignItems: 'center' },
  tabBtnActive: { backgroundColor: Colors.surface, ...Shadow.sm },
  tabText: { fontSize: FontSize.sm, fontWeight: '700', color: Colors.textMuted },
  tabTextActive: { color: Colors.primary },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.sm, padding: Spacing.xl },
  emptyText: { fontSize: FontSize.sm, color: Colors.textMuted, fontWeight: '600' },

  listContent: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: Spacing.xxl },

  row: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg,
    padding: Spacing.sm, borderWidth: 1, borderColor: Colors.border, ...Shadow.sm,
  },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  avatarPlaceholder: { backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: 'white', fontWeight: '900', fontSize: FontSize.md },
  name: { flex: 1, fontSize: FontSize.sm, fontWeight: '800', color: Colors.text },

  iconBtn: {
    width: 32, height: 32, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.surfaceAlt,
  },
  actionRow: { flexDirection: 'row', gap: 6 },
  acceptBtn: { backgroundColor: 'rgba(140,107,66,0.1)' },
  rejectBtn: { backgroundColor: 'rgba(239,68,68,0.08)' },
});
