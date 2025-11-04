// src/contexts/UserContext.jsx
import React, { createContext, useContext, useState, useEffect } from 'react';
import { authService } from '../services/authService';

const UserContext = createContext();

export const useUser = () => {
  const context = useContext(UserContext);
  if (!context) {
    throw new Error('useUser must be used within a UserProvider');
  }
  return context;
};

export const UserProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadUser = async () => {
    try {
      setLoading(true);
      const currentUser = authService.getCurrentUser();
      if (currentUser && !authService.isTokenExpired()) {
        setUser(currentUser);
        authService.setAutoLogout();
      } else {
        setUser(null);
        authService.logout();
      }
    } catch (error) {
      console.error('Error loading user:', error);
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUser();
  }, []);

  const login = async (email, password) => {
    try {
      const result = await authService.login(email, password);
      if (result.message === 'success') {
        loadUser();
        return { success: true };
      }
      return { success: false, ...result };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const logout = () => {
    authService.logout();
    setUser(null);
  };

  const refresh = async () => {
    try {
      await authService.refresh();
      loadUser();
      return { success: true };
    } catch (error) {
      logout();
      return { success: false, error: error.message };
    }
  };

  const value = {
    user,
    loading,
    isAuthenticated: !!user && !authService.isTokenExpired(),
    login,
    logout,
    refresh,
    hasRole: authService.hasRole,
  };

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>;
};