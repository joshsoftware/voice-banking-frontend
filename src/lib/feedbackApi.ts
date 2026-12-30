import { adminFetch } from './adminApi'
import { AUTH_API_BASE } from './constants'

export type Feedback = {
  id: string
  username: string
  email: string
  session_id: string
  device_id: string | null
  description: string
  image_object_key: string
  image_content_type: string
  image_size: number
  created_at: string
  image_url: string
}

export type FeedbackResponse = {
  feedbacks: Feedback[]
  total: number
  skip: number
  limit: number
}

export const feedbackApi = {
  /**
   * Fetch feedback with pagination
   */
  async getFeedback(skip: number = 0, limit: number = 10): Promise<Feedback[]> {
    const response = await adminFetch(`${AUTH_API_BASE}/api/feedback?skip=${skip}&limit=${limit}`)
    if (!response.ok) throw new Error(`Failed to fetch feedback (${response.status})`)
    return response.json()
  },

  /** The screenshot needs the admin token, so it cannot be a plain <img src>. Returns a blob URL. */
  async getImageUrl(imageUrl: string): Promise<string> {
    const response = await adminFetch(imageUrl)
    if (!response.ok) throw new Error(`Failed to fetch screenshot (${response.status})`)
    return URL.createObjectURL(await response.blob())
  },
}
