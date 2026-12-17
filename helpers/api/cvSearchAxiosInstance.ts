import axios from 'axios'
import { CV_SEARCH_API_BASE_URL } from '@/contants/urls'

const cvSearchAxiosInstance = axios.create({
  baseURL: CV_SEARCH_API_BASE_URL,
  headers: {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  },
  timeout: 60000, // CV processing can take time
})

// CV Search authorizes calls with the user's Kartezya HR token and checks
// its roles (ADMIN, HR, TEAM_LEADER), so no API key is sent from the browser.
cvSearchAxiosInstance.interceptors.request.use((config) => {
  const token = typeof window !== 'undefined' ? localStorage.getItem('hr_auth_token') : null
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

export default cvSearchAxiosInstance
