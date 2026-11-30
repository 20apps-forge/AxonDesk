import { Link } from "../router/AppRouter";
import { Icon, Section, Text } from "../components/ui";
import { DeviceList } from "../components/sections/DeviceList";

export function DashboardPage({ devices = [] }) {
  const online = devices.filter((d) => d.status === "online").length;

  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">Dashboard</Text>
      </div>

      <div className="grid grid--stats">
        <div className="stat">
          <Text as="span" variant="caption">Devices online</Text>
          <span className="stat__value">{online}</span>
        </div>
        <div className="stat">
          <Text as="span" variant="caption">Total devices</Text>
          <span className="stat__value">{devices.length}</span>
        </div>
      </div>

      <DeviceList devices={devices} />

      <Section title="Quick actions">
        <div className="form__row">
          <Link to="/devices" className="btn btn--secondary btn--sm">
            <Icon name="devices" size={13} /> Devices
          </Link>
          <Link to="/files" className="btn btn--secondary btn--sm">
            <Icon name="upload" size={13} /> Transfer files
          </Link>
          <Link to="/logs" className="btn btn--secondary btn--sm">
            <Icon name="terminal" size={13} /> Run command
          </Link>
        </div>
      </Section>
    </div>
  );
}
