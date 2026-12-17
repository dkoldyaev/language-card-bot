import { useCallback, useState } from 'react';
import useStore from '../../store/useStore';
import apiClient from '../api/client';

/**
 * Asks the server again for the definitions of words that got none. The words turn PENDING
 * right away; the server's events then bring the definitions, or report the words again.
 */
export function useRetryDefinitions() {
  const [retrying, setRetrying] = useState(false);
  const [failed, setFailed] = useState(false);

  const retry = useCallback(async (wordIds: number[]) => {
    if (wordIds.length === 0) return;
    setRetrying(true);
    setFailed(false);
    try {
      await apiClient.post('/add_word/retry', { wordIds });
      useStore.getState().setWordsDefinitionsStatus(wordIds.map((wordId) => ({ wordId, status: 'PENDING' })));
    } catch (error) {
      console.error('Failed to retry definitions:', error);
      setFailed(true);
    } finally {
      setRetrying(false);
    }
  }, []);

  return { retry, retrying, failed };
}
