import axios from 'axios';
import useStore from '../../store/useStore';
import { trackEvent } from '../lib/analytics';

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL;
if (!apiBaseUrl) {
  throw new Error('VITE_API_BASE_URL is required');
}

/**
 * Where a card picture is shown from. Pictures whose provider forbids permanent hotlinking
 * (Pixabay) are copied by the backend and served from there.
 */
export function imageSrc(image: { id: number; url: string; hosted: boolean }): string {
  return image.hosted ? `${apiBaseUrl}/image/${image.id}/file` : image.url;
}

const apiClient = axios.create({
  baseURL: apiBaseUrl,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use(
  (config) => {
    const state = useStore.getState();
    const token = state.token;
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// These answer 401 for wrong credentials, not for an expired session: the sign-in form shows the
// error, and the session the browser already has stays.
const SIGN_IN_PATHS = new Set(['/auth/login', '/auth/register', '/auth/google']);

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401 && !SIGN_IN_PATHS.has(error.config?.url)) {
      if (useStore.getState().token) {
        useStore.getState().reset();
      }
    }
    
    // Ignore aborted requests from error tracking.
    if (
      !axios.isCancel(error)
    ) {
      trackEvent('API Error', { 
        status: error.response?.status || 'network_error', 
        url: error.config?.url || 'unknown_url' 
      });
    }

    return Promise.reject(error);
  }
);

export default apiClient;
