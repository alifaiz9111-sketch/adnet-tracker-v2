import { useCallback, useEffect, useState } from "react";
import { usersApi } from "../api/client";
import QueueTable from "../components/QueueTable";

const PERMISSION_CODES = [
  "MOD_A",
  "MOD_B",
  "MOD_C",
  "MOD_D",
  "MOD_E",
  "MOD_F",
  "MOD_G",
  "BILL_NONGST_TAB",
  "BILL_GST_CA_TAB",
  "STAFF_MANAGE",
  "EXEC_VIEW",
];

export default function StaffRbacPage() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [accountType, setAccountType] = useState("STAFF");
  const [primaryStation, setPrimaryStation] = useState("");
  const [selectedPerms, setSelectedPerms] = useState(["MOD_A"]);
  const [creating, setCreating] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const data = await usersApi.list();
      setUsers(data.users || []);
    } catch (err) {
      setErrorMsg(err.message || "Failed to load users");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  function toggleNewPerm(code) {
    setSelectedPerms((prev) =>
      prev.includes(code) ? prev.filter((p) => p !== code) : [...prev, code]
    );
  }

  async function handleCreateUser(e) {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");
    setCreating(true);
    try {
      await usersApi.create({
        username,
        full_name: fullName,
        password,
        account_type: accountType,
        primary_station: primaryStation || null,
        permissions: selectedPerms,
        is_active: true,
      });
      setUsername("");
      setFullName("");
      setPassword("");
      setPrimaryStation("");
      setSelectedPerms(["MOD_A"]);
      setSuccessMsg("Staff member created.");
      loadUsers();
    } catch (err) {
      setErrorMsg(err.message || "Failed to create user");
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleActive(u) {
    setErrorMsg("");
    setSuccessMsg("");
    try {
      await usersApi.update(u.user_id, { is_active: !u.is_active });
      setSuccessMsg(`Updated status for ${u.username}.`);
      loadUsers();
    } catch (err) {
      setErrorMsg(err.message || "Failed to update user");
    }
  }

  async function handleToggleUserPerm(u, code) {
    const current = Array.isArray(u.permissions) ? u.permissions : [];
    const nextPerms = current.includes(code)
      ? current.filter((p) => p !== code)
      : [...current, code];

    setErrorMsg("");
    setSuccessMsg("");
    try {
      await usersApi.update(u.user_id, { permissions: nextPerms });
      setSuccessMsg(`Updated permissions for ${u.username}.`);
      loadUsers();
    } catch (err) {
      setErrorMsg(err.message || "Failed to update permissions");
    }
  }

  const columns = [
    { key: "username", label: "Username" },
    { key: "full_name", label: "Full Name" },
    { key: "account_type", label: "Role" },
    {
      key: "primary_station",
      label: "Station",
      render: (u) => u.primary_station || "—",
    },
    {
      key: "permissions",
      label: "Permissions",
      render: (u) => (
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          {PERMISSION_CODES.map((code) => {
            const active = (u.permissions || []).includes(code);
            return (
              <button
                key={code}
                type="button"
                className={active ? "ali-btn" : "ali-btn ali-btn-secondary"}
                style={{ padding: "4px 10px", fontSize: "14px" }}
                onClick={() => handleToggleUserPerm(u, code)}
              >
                {code}
              </button>
            );
          })}
        </div>
      ),
    },
    {
      key: "is_active",
      label: "Status",
      render: (u) => (
        <button
          type="button"
          className="ali-btn ali-btn-secondary"
          onClick={() => handleToggleActive(u)}
        >
          {u.is_active ? "Active" : "Inactive"}
        </button>
      ),
    },
  ];

  return (
    <div style={{ display: "grid", gap: "18px" }}>
      {errorMsg ? <div className="ali-error-box">{errorMsg}</div> : null}
      {successMsg ? <div className="ali-success-box">{successMsg}</div> : null}

      <form onSubmit={handleCreateUser} className="ali-card" style={{ display: "grid", gap: "14px" }}>
        <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 600 }}>Add Staff Member</h2>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "12px" }}>
          <input
            className="ali-input"
            placeholder="Username *"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
          <input
            className="ali-input"
            placeholder="Full Name *"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
          <input
            type="password"
            className="ali-input"
            placeholder="Password (min 6 chars) *"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <select
            className="ali-select"
            value={accountType}
            onChange={(e) => setAccountType(e.target.value)}
          >
            <option value="STAFF">STAFF</option>
            <option value="MANAGER">MANAGER</option>
            <option value="ADMIN">ADMIN</option>
            <option value="CEO">CEO</option>
            <option value="SUPER_ADMIN">SUPER_ADMIN</option>
          </select>
          <input
            className="ali-input"
            placeholder="Primary Station (optional)"
            value={primaryStation}
            onChange={(e) => setPrimaryStation(e.target.value)}
          />
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ color: "var(--text-muted)", marginRight: "6px" }}>Permissions:</span>
          {PERMISSION_CODES.map((code) => {
            const checked = selectedPerms.includes(code);
            return (
              <button
                key={code}
                type="button"
                className={checked ? "ali-btn" : "ali-btn ali-btn-secondary"}
                style={{ padding: "6px 12px" }}
                onClick={() => toggleNewPerm(code)}
              >
                {code}
              </button>
            );
          })}
        </div>

        <div>
          <button type="submit" className="ali-btn" disabled={creating}>
            {creating ? "Creating..." : "Create Staff User"}
          </button>
        </div>
      </form>

      <QueueTable
        columns={columns}
        rows={users}
        rowKey="user_id"
        loading={loading}
        emptyText="No staff accounts found."
      />
    </div>
  );
}