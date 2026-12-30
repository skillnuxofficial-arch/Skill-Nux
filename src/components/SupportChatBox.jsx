import React, { useState, useEffect, useRef } from 'react';
import ChatMessageText from './ChatMessageText';
import { getSkillNuxAIReply } from '../utils/skillnuxAI';
import './SupportChatBox.css';

export default function SupportChatBox() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([
    {
      sender: 'bot',
      text: 'Hi! I am **SkillNux AI**. Ask me anything — payments, escrow, 15% commission, plans, projects, quiz score, or password reset!'
    }
  ]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const chatBodyRef = useRef(null);

  useEffect(() => {
    if (chatBodyRef.current) {
      chatBodyRef.current.scrollTop = chatBodyRef.current.scrollHeight;
    }
  }, [messages, isOpen, thinking]);

  const handleSend = async (e) => {
    e.preventDefault();
    const userText = input.trim();
    if (!userText || thinking) return;

    const updated = [...messages, { sender: 'user', text: userText }];
    setMessages(updated);
    setInput('');
    setThinking(true);

    try {
      let storedUser = null;
      try {
        storedUser = JSON.parse(localStorage.getItem('skillnux_user') || 'null');
      } catch {
        storedUser = null;
      }

      const history = messages.slice(-10).map((m) => ({
        role: m.sender === 'user' ? 'user' : 'assistant',
        text: m.text
      }));

      const { text: reply } = await getSkillNuxAIReply({
        message: userText,
        history,
        role: storedUser?.type || 'visitor',
        context: storedUser ? { user: storedUser } : {}
      });

      setMessages((prev) => [...prev, { sender: 'bot', text: reply }]);
    } finally {
      setThinking(false);
    }
  };

  return (
    <div className="support-chat-wrapper">
      {isOpen && (
        <div className="support-chat-window">
          <div className="support-chat-header">
            <span>🤖 SkillNux AI</span>
            <button onClick={() => setIsOpen(false)} aria-label="Close chat">✕</button>
          </div>

          <div className="support-chat-body" ref={chatBodyRef}>
            {messages.map((m, i) => (
              <div key={i} className={`chat-bubble ${m.sender}`}>
                <ChatMessageText text={m.text} />
              </div>
            ))}
            {thinking && (
              <div className="chat-bubble bot" style={{ opacity: 0.75 }}>
                Thinking...
              </div>
            )}
          </div>

          <form className="support-chat-footer" onSubmit={handleSend}>
            <input
              type="text"
              className="support-chat-input"
              placeholder="Ask anything (English / Hinglish)..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <button type="submit" className="support-chat-send" disabled={thinking}>➤</button>
          </form>
        </div>
      )}

      {!isOpen && (
        <button className="support-chat-btn" onClick={() => setIsOpen(true)} aria-label="Open SkillNux AI chat">
          💬
        </button>
      )}
    </div>
  );
}
