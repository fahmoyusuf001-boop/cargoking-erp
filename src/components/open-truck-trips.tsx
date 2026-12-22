export function OpenTruckTrips({ trips, canClose, back }: { trips: { id: string; plate: string; container: string; client: string; blNumber: string; containerBadge?: string; loaded: string; destination: string; owner: string }[]; canClose: boolean; back: string }) {
  if (!trips.length) return null;
  return (
    <section className="section">
      <h2>Open trips for this truck</h2>
      <p className="muted">Close trip frees the truck. Payment still waits until Empty Return attaches the EIR.</p>
      <table>
        <thead><tr><th>Truck</th><th>Container</th><th>Client</th><th>BL</th><th>Loaded</th><th>Destination</th><th>Owner</th><th></th></tr></thead>
        <tbody>
          {trips.map((trip) => (
            <tr key={trip.id}>
              <td>{trip.plate}</td>
              <td>{trip.container}</td>
              <td>{trip.client}</td>
              <td>{trip.blNumber}{trip.containerBadge ? ` ${trip.containerBadge}` : ""}</td>
              <td>{trip.loaded}</td>
              <td>{trip.destination}</td>
              <td>{trip.owner}</td>
              <td>
                {canClose ? (
                  <form action="/api/transport/close" method="post">
                    <input type="hidden" name="tripId" value={trip.id} />
                    <input type="hidden" name="back" value={back} />
                    <button className="btn secondary tiny" type="submit">Close trip</button>
                  </form>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
