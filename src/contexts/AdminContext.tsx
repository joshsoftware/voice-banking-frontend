import { createContext, useContext, useState } from 'react'
import type { ReactNode } from 'react'
import { adminLogin, clearAdminToken, getAdminToken } from '@/lib/adminApi'

interface AdminContextType {
  isAdminAuthenticated: boolean
  isLoading: boolean
  login: (username: string, password: string) => Promise<boolean>
  logout: () => void
}

const AdminContext = createContext<AdminContextType | undefined>(undefined)

export const AdminProvider = ({ children }: { children: ReactNode }) => {
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState<boolean>(() => getAdminToken() !== null)
  const isLoading = false

  const login = async (username: string, password: string): Promise<boolean> => {
    const success = await adminLogin(username, password)
    setIsAdminAuthenticated(success)
    return success
  }

  const logout = () => {
    setIsAdminAuthenticated(false)
    clearAdminToken()
  }

  return (
    <AdminContext.Provider value={{ isAdminAuthenticated, isLoading, login, logout }}>
      {children}
    </AdminContext.Provider>
  )
}

export const useAdmin = (): AdminContextType => {
  const context = useContext(AdminContext)
  if (context === undefined) {
    throw new Error('useAdmin must be used within an AdminProvider')
  }
  return context
}
