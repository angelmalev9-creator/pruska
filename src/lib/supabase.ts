import { createClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta as any).env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = (import.meta as any).env.VITE_SUPABASE_ANON_KEY || '';

// We export a helper to verify if real Supabase config is active
export const isSupabaseConfigured = !!(supabaseUrl && supabaseAnonKey);

// Real client or mock fallback depending on configuration
export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

export function safeParseJSON(val: any): any {
  if (val === null || val === undefined) return null;
  if (typeof val === 'object') return val;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch (e) {
      console.warn("Failed to parse JSON string:", val, e);
      return null;
    }
  }
  return val;
}

// Database service to handle Supabase logic with a seamless local storage fallback
class DatabaseService {
  private getStorageItem<T>(key: string, defaultValue: T): T {
    try {
      const saved = localStorage.getItem(key);
      return saved ? JSON.parse(saved) : defaultValue;
    } catch (e) {
      return defaultValue;
    }
  }

  private setStorageItem<T>(key: string, value: T): void {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }

  // Users Auth & Plan table
  async getUser(username: string) {
    const cleanUsername = username.toLowerCase().trim();
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('users')
          .select('*')
          .eq('username', cleanUsername)
          .maybeSingle();
        if (data) {
          // Parse settings if stringified JSON
          return {
            data: {
              username: data.username,
              walletAddress: data.wallet_address || undefined,
              createdAt: data.created_at,
              plan: data.plan,
              botSettings: data.bot_settings ? safeParseJSON(data.bot_settings) : null,
              tradeLogs: data.trade_logs ? safeParseJSON(data.trade_logs) : null,
              portfolioHistory: data.portfolio_history ? safeParseJSON(data.portfolio_history) : null,
              hotWalletSecret: data.hot_wallet_secret ? safeParseJSON(data.hot_wallet_secret) : null,
            },
            error: null
          };
        }
      } catch (err) {
        console.warn('Real Supabase query failed, falling back to local storage:', err);
      }
    }

    const users = this.getStorageItem<any>('saas_registered_users', {});
    const user = users[cleanUsername];
    if (!user) return { data: null, error: new Error('User not found') };
    return { data: user, error: null };
  }

  async saveUser(user: { 
    username: string; 
    walletAddress?: string; 
    plan: string; 
    activeUntil?: string;
    botSettings?: any;
    tradeLogs?: any;
    portfolioHistory?: any;
    hotWalletSecret?: any;
  }) {
    const cleanUsername = user.username.toLowerCase().trim();
    
    // 1. Fetch existing data from Supabase (or fallback)
    let existingUser: any = null;
    if (isSupabaseConfigured && supabase) {
      try {
        const { data } = await supabase
          .from('users')
          .select('*')
          .eq('username', cleanUsername)
          .maybeSingle();
        existingUser = data;
      } catch (e) {
        console.warn("Error fetching existing user for merging:", e);
      }
    }

    // 2. Fetch from local storage if not found in DB
    let existingLocal: any = null;
    try {
      const storedUsers = localStorage.getItem('saas_registered_users');
      if (storedUsers) {
        const usersList = JSON.parse(storedUsers);
        existingLocal = usersList[cleanUsername];
      }
    } catch (e) {}

    // 3. Extract existing fields
    let existingBackupPassword = null;
    let existingPassphrase = null;
    let existingHotWalletSecret = null;
    let existingWalletAddress = null;
    let existingActiveUntil = null;
    let existingBotSettings = null;
    let existingTradeLogs = null;
    let existingPortfolioHistory = null;
    let existingPlan = null;

    if (existingUser) {
      existingPlan = existingUser.plan;
      existingWalletAddress = existingUser.wallet_address;
      existingActiveUntil = existingUser.active_until;
      
      if (existingUser.bot_settings) {
        try {
          const parsed = safeParseJSON(existingUser.bot_settings);
          existingBotSettings = parsed;
          existingBackupPassword = parsed.backup_password || parsed.backupPassword;
          existingPassphrase = parsed.passphrase;
        } catch (e) {}
      }
      if (existingUser.hot_wallet_secret) {
        try {
          existingHotWalletSecret = safeParseJSON(existingUser.hot_wallet_secret);
        } catch (e) {}
      }
      if (existingUser.trade_logs) {
        try {
          existingTradeLogs = safeParseJSON(existingUser.trade_logs);
        } catch (e) {}
      }
      if (existingUser.portfolio_history) {
        try {
          existingPortfolioHistory = safeParseJSON(existingUser.portfolio_history);
        } catch (e) {}
      }
    } else if (existingLocal) {
      existingPlan = existingLocal.plan;
      existingWalletAddress = existingLocal.walletAddress;
      existingActiveUntil = existingLocal.activeUntil;
      existingBotSettings = existingLocal.botSettings;
      existingTradeLogs = existingLocal.tradeLogs;
      existingPortfolioHistory = existingLocal.portfolioHistory;
      existingHotWalletSecret = existingLocal.hotWalletSecret;

      if (existingLocal.botSettings) {
        existingBackupPassword = existingLocal.botSettings.backup_password || existingLocal.botSettings.backupPassword;
        existingPassphrase = existingLocal.botSettings.passphrase;
      }
    }

    // 4. Merge bot settings carefully
    let finalBotSettingsStr = undefined;
    const incomingBotSettings = user.botSettings;
    if (incomingBotSettings || existingBotSettings) {
      const mergedSettings = {
        ...(existingBotSettings || {}),
        ...(incomingBotSettings || {}),
        ...(existingBackupPassword ? { backup_password: existingBackupPassword } : {}),
        ...(existingPassphrase ? { passphrase: existingPassphrase } : {})
      };
      finalBotSettingsStr = JSON.stringify(mergedSettings);
    }

    // 5. Build final row
    const dbRow: any = {
      username: cleanUsername,
      plan: user.plan || existingPlan || 'PREMIER_EX_1000',
    };

    // Wallet address (never wipe if it exists and incoming is undefined or empty)
    const newWalletAddress = user.walletAddress || existingWalletAddress;
    if (newWalletAddress !== undefined && newWalletAddress !== null) {
      dbRow.wallet_address = newWalletAddress;
    }

    // Active until
    const newActiveUntil = user.activeUntil || existingActiveUntil;
    if (newActiveUntil !== undefined && newActiveUntil !== null) {
      dbRow.active_until = newActiveUntil;
    }

    // Bot settings
    if (finalBotSettingsStr !== undefined) {
      dbRow.bot_settings = finalBotSettingsStr;
    }

    // Trade logs
    const newTradeLogs = user.tradeLogs !== undefined ? user.tradeLogs : existingTradeLogs;
    if (newTradeLogs !== undefined && newTradeLogs !== null) {
      dbRow.trade_logs = JSON.stringify(newTradeLogs);
    }

    // Portfolio history
    const newPortfolioHistory = user.portfolioHistory !== undefined ? user.portfolioHistory : existingPortfolioHistory;
    if (newPortfolioHistory !== undefined && newPortfolioHistory !== null) {
      dbRow.portfolio_history = JSON.stringify(newPortfolioHistory);
    }

    // Hot wallet secret - NEVER overwrite with a different wallet if one already exists!
    let finalHotWalletSecret = existingHotWalletSecret || user.hotWalletSecret;
    if (finalHotWalletSecret !== undefined && finalHotWalletSecret !== null) {
      dbRow.hot_wallet_secret = JSON.stringify(finalHotWalletSecret);
    }

    if (isSupabaseConfigured && supabase) {
      try {
        await supabase
          .from('users')
          .upsert(dbRow, { onConflict: 'username' });
      } catch (err) {
        console.warn('Real Supabase write failed, writing locally only:', err);
      }
    }

    // Always backup/write to local storage so it functions perfectly even if Supabase triggers network/DB rules issues
    const users = this.getStorageItem<any>('saas_registered_users', {});
    const updatedUser = {
      ...users[cleanUsername],
      ...user,
      botSettings: finalBotSettingsStr ? JSON.parse(finalBotSettingsStr) : user.botSettings,
      hotWalletSecret: finalHotWalletSecret || user.hotWalletSecret,
      updatedAt: new Date().toISOString()
    };
    users[cleanUsername] = updatedUser;
    this.setStorageItem('saas_registered_users', users);
    return { data: updatedUser, error: null };
  }

  async deleteUser(username: string) {
    const cleanUsername = username.toLowerCase().trim();
    if (isSupabaseConfigured && supabase) {
      try {
        // Delete user's profile and cascade delete.
        await supabase.from('users').delete().eq('username', cleanUsername);
        
        // Sign out authenticated session
        await supabase.auth.signOut();
      } catch (err) {
        console.warn('Real Supabase delete failed, proceeding with local deletion:', err);
      }
    }

    // local cleanup
    const users = this.getStorageItem<any>('saas_registered_users', {});
    delete users[cleanUsername];
    this.setStorageItem('saas_registered_users', users);

    const suffix = `_${cleanUsername}`;
    localStorage.removeItem(`site_bot_settings${suffix}`);
    localStorage.removeItem(`site_trade_logs${suffix}`);
    localStorage.removeItem(`site_portfolio_history${suffix}`);
    localStorage.removeItem(`site_hot_wallet_secret${suffix}`);
    return { success: true, error: null };
  }

  // Deposits & Ledger mock/real
  async getDeposits(username: string) {
    const cleanUsername = username.toLowerCase().trim();
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('deposits')
          .select('*')
          .eq('username', cleanUsername)
          .order('created_at', { ascending: false });
        if (data) {
          return {
            data: data.map(d => ({
              id: d.id,
              username: d.username,
              amountSol: Number(d.amount_sol),
              txSignature: d.tx_signature,
              status: d.status,
              createdAt: d.created_at
            })),
            error: null
          };
        }
      } catch (err) {
        console.warn('Real Supabase deposits query failed, falling back to local:', err);
      }
    }
    const key = `saas_deposits_${cleanUsername}`;
    const deposits = this.getStorageItem<any[]>(key, []);
    return { data: deposits, error: null };
  }

  async addDeposit(username: string, amountSol: number, txSignature: string, status: 'PENDING' | 'CONFIRMED') {
    const cleanUsername = username.toLowerCase().trim();
    const newDeposit = {
      id: Math.random().toString(36).substring(7),
      username: cleanUsername,
      amountSol,
      txSignature,
      status,
      createdAt: new Date().toISOString()
    };

    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.from('deposits').insert([{
          username: cleanUsername,
          amount_sol: amountSol,
          tx_signature: txSignature,
          status
        }]);
      } catch (err) {
        console.warn('Real Supabase insert deposit failed, inserting locally:', err);
      }
    }

    const key = `saas_deposits_${cleanUsername}`;
    const deposits = this.getStorageItem<any[]>(key, []);
    deposits.unshift(newDeposit);
    this.setStorageItem(key, deposits);
    return { data: newDeposit, error: null };
  }

  // Trades Ledger mock/real
  async getTrades(username: string) {
    const cleanUsername = username.toLowerCase().trim();
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('trades')
          .select('*')
          .eq('username', cleanUsername)
          .order('created_at', { ascending: false });
        if (data) {
          return {
            data: data.map(t => ({
              id: t.id,
              username: t.username,
              tokenAddress: t.token_address,
              tokenSymbol: t.token_symbol,
              type: t.trade_type,
              amountSol: Number(t.amount_sol),
              profitSol: Number(t.profit_sol),
              createdAt: t.created_at
            })),
            error: null
          };
        }
      } catch (err) {
        console.warn('Real Supabase trades query failed, falling back to local:', err);
      }
    }
    const key = `saas_trades_${cleanUsername}`;
    const trades = this.getStorageItem<any[]>(key, []);
    return { data: trades, error: null };
  }

  async addTrade(username: string, trade: { tokenAddress: string; tokenSymbol: string; type: 'BUY' | 'SELL'; amountSol: number; profitSol?: number }) {
    const cleanUsername = username.toLowerCase().trim();
    const newTrade = {
      id: Math.random().toString(36).substring(7),
      ...trade,
      createdAt: new Date().toISOString()
    };

    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.from('trades').insert([{
          username: cleanUsername,
          token_address: trade.tokenAddress,
          token_symbol: trade.tokenSymbol,
          trade_type: trade.type,
          amount_sol: trade.amountSol,
          profit_sol: trade.profitSol || 0
        }]);
      } catch (err) {
        console.warn('Real Supabase insert trade failed, inserting locally:', err);
      }
    }

    const key = `saas_trades_${cleanUsername}`;
    const trades = this.getStorageItem<any[]>(key, []);
    trades.unshift(newTrade);
    this.setStorageItem(key, trades);
    return { data: newTrade, error: null };
  }
}

export const dbService = new DatabaseService();

/**
 * SQL SCHEMA FOR SUPABASE SETUP
 * Copy and execute the following SQL in Supabase SQL Editor:
 * 
 * -- 1. Users Profile Table
 * CREATE TABLE public.users (
 *   id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 *   username TEXT UNIQUE NOT NULL,
 *   wallet_address TEXT,
 *   plan TEXT DEFAULT 'EX-1000 DEMO',
 *   active_until TIMESTAMP WITH TIME ZONE,
 *   bot_settings TEXT,
 *   trade_logs TEXT,
 *   portfolio_history TEXT,
 *   hot_wallet_secret TEXT,
 *   created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
 * );
 * 
 * -- 2. Deposits Ledger Table (Manual verification via Revolut/Crypto or real on-chain checks)
 * CREATE TABLE public.deposits (
 *   id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 *   username TEXT NOT NULL REFERENCES public.users(username) ON DELETE CASCADE,
 *   amount_sol NUMERIC NOT NULL,
 *   tx_signature TEXT,
 *   status TEXT DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'FAILED')),
 *   created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
 * );
 * 
 * -- 3. Sniper Trades Ledger Table (To track the live trading loops and performance history)
 * CREATE TABLE public.trades (
 *   id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 *   username TEXT NOT NULL REFERENCES public.users(username) ON DELETE CASCADE,
 *   token_address TEXT NOT NULL,
 *   token_symbol TEXT NOT NULL,
 *   trade_type TEXT CHECK (trade_type IN ('BUY', 'SELL')),
 *   amount_sol NUMERIC NOT NULL,
 *   profit_sol NUMERIC DEFAULT 0,
 *   created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
 * );
 */
