import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import i18n from "@wavvon/i18n";
import { identityErrorText } from "@wavvon/ui";

interface UseFriendsParams {
  setError: (msg: string) => void;
  setToast: (msg: string) => void;
}

export function useFriends({ setError, setToast }: UseFriendsParams) {
  const [showFriends, setShowFriends] = useState(false);

  function openFriends() {
    setShowFriends(true);
  }

  async function handleUserAddFriend(publicKey: string, selfPublicKey: string | null, displayName: string, hubUrl?: string) {
    if (publicKey === selfPublicKey) return;
    try {
      await invoke("send_friend_request", { targetPublicKey: publicKey, friendHubUrl: hubUrl ?? null, displayName });
      setToast(i18n.t("toast.friend_request_sent", { name: displayName }));
    } catch (e) {
      setError(identityErrorText(e));
    }
  }

  return {
    showFriends,
    setShowFriends,
    openFriends,
    handleUserAddFriend,
  };
}
