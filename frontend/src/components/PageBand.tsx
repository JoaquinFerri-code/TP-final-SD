/**
 * Franja coral con la que empieza cada pantalla con sesión: el título (`h1`, en
 * blanco) y, si corresponde, la acción principal (botón blanco con texto coral,
 * clase `button button-on-band`).
 */
import { Icon, type IconName } from './Icons';

export function PageBand({
  title,
  icon,
  action,
}: {
  title: React.ReactNode;
  icon?: IconName;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-band">
      <h1 className="page-band-title">
        {icon && (
          <span className="page-band-icon" aria-hidden="true">
            <Icon name={icon} size={22} />
          </span>
        )}
        {title}
      </h1>
      {action && <div className="page-band-action">{action}</div>}
    </div>
  );
}
