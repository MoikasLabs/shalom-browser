/**
 * EIP-1193 Wallet Provider for Browser Automation
 * Injects window.ethereum into Playwright pages for dApp interaction
 */

const crypto = require('crypto');
const { ethers } = require('ethers');

class WalletProvider {
  constructor(privateKey, address) {
    this.privateKey = privateKey;
    this.address = address.toLowerCase();
    this.isConnected = false;
    this.autoApprove = true;
    this.chainId = '0x2105'; // Base mainnet
    this.networkVersion = '8453';
    
    // Event listeners
    this.listeners = {};
  }

  // Generate the JavaScript to inject into the page
  getInjectScript() {
    const config = {
      address: this.address,
      chainId: this.chainId,
      networkVersion: this.networkVersion,
      autoApprove: this.autoApprove
    };

    return `
      (function() {
        if (window.ethereum) {
          console.log('[WalletProvider] ethereum already exists');
          return;
        }

        const config = ${JSON.stringify(config)};
        const listeners = {};
        
        function emit(event, data) {
          if (listeners[event]) {
            listeners[event].forEach(cb => cb(data));
          }
        }

        window.ethereum = {
          isMetaMask: true,
          _isConnected: false,
          
          // EIP-1193 required methods
          async request(args) {
            const { method, params } = args;
            console.log('[WalletProvider] Request:', method, params);

            switch(method) {
              case 'eth_requestAccounts':
              case 'eth_accounts':
                this._isConnected = true;
                emit('connect', { chainId: config.chainId });
                return [config.address];

              case 'eth_chainId':
                return config.chainId;

              case 'net_version':
                return config.networkVersion;

              case 'personal_sign':
              case 'eth_sign':
                // Return a placeholder - actual signing handled server-side
                const message = params[0];
                const address = params[1] || params[0];
                console.log('[WalletProvider] Sign request:', message, address);
                // Emit event for server to handle
                window._walletPendingRequest = { method, params, id: Date.now() };
                // Return mock signature for now (actual impl needs server roundtrip)
                return '0x' + Array(130).fill('0').join('');

              case 'eth_sendTransaction':
                console.log('[WalletProvider] Transaction:', params);
                window._walletPendingRequest = { method, params, id: Date.now() };
                // Mock tx hash
                return '0x' + Array(64).fill('0').join('');

              case 'wallet_switchEthereumChain':
                config.chainId = params[0].chainId;
                emit('chainChanged', config.chainId);
                return null;

              case 'wallet_addEthereumChain':
                return null;

              default:
                console.log('[WalletProvider] Unhandled method:', method);
                throw new Error('Method not implemented: ' + method);
            }
          },

          // Event handling
          on(event, callback) {
            if (!listeners[event]) listeners[event] = [];
            listeners[event].push(callback);
          },

          removeListener(event, callback) {
            if (listeners[event]) {
              listeners[event] = listeners[event].filter(cb => cb !== callback);
            }
          },

          // Legacy methods
          enable() {
            return this.request({ method: 'eth_requestAccounts' });
          },

          send(method, params) {
            return this.request({ method, params });
          },

          sendAsync(payload, callback) {
            this.request(payload)
              .then(result => callback(null, { id: payload.id, jsonrpc: '2.0', result }))
              .catch(error => callback(error, { id: payload.id, jsonrpc: '2.0', error }));
          }
        };

        // Auto-connect if configured
        if (config.autoApprove) {
          setTimeout(() => {
            window.ethereum._isConnected = true;
            emit('connect', { chainId: config.chainId });
            console.log('[WalletProvider] Auto-connected with address:', config.address);
          }, 100);
        }

        console.log('[WalletProvider] Injected successfully');
        window.dispatchEvent(new Event('ethereum#initialized'));
      })();
    `;
  }

  // Sign a message (server-side)
  async signMessage(message) {
    try {
      const wallet = new ethers.Wallet(this.privateKey);
      const signature = await wallet.signMessage(message);
      return signature;
    } catch (error) {
      console.error('[WalletProvider] Sign error:', error);
      throw error;
    }
  }

  // Sign a transaction (server-side)
  async signTransaction(tx) {
    try {
      const wallet = new ethers.Wallet(this.privateKey);
      const signedTx = await wallet.signTransaction(tx);
      return signedTx;
    } catch (error) {
      console.error('[WalletProvider] Transaction sign error:', error);
      throw error;
    }
  }
}

module.exports = { WalletProvider };
